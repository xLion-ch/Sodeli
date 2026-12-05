<?php

declare(strict_types=1);

namespace Sodeli\Tests;

use Psr\Http\Message\ResponseInterface;
use Sodeli\Config;
use Sodeli\DatabaseConfig;
use Sodeli\Push\Base64Url;
use Sodeli\Push\EcKeys;
use Sodeli\Push\PushTransport;

final class RemindersTest extends DatabaseTestCase
{
    private const string TOKEN = 'a-cron-token-of-some-length';

    private const string ENDPOINT = 'https://fcm.googleapis.com/fcm/send/device-1';

    private string $token;

    private string $space;

    /** @var array{private: string, public: string} the browser's key pair */
    private array $browser;

    private string $authSecret;

    private FakeTransport $transport;

    protected function setUp(): void
    {
        $this->transport = new FakeTransport();
        parent::setUp();
        $this->token = $this->setUpAdmin();
        $spaces = self::json($this->request('GET', '/api/spaces', $this->auth()))['spaces'];
        self::assertIsArray($spaces);
        self::assertIsArray($spaces[0]);
        self::assertIsString($spaces[0]['id']);
        $this->space = $spaces[0]['id'];
        $this->browser = EcKeys::generate();
        $this->authSecret = random_bytes(16);
    }

    protected function config(): Config
    {
        return new Config(false, new DatabaseConfig('127.0.0.1', 1, 'none', 'none', 'none'), cronToken: self::TOKEN);
    }

    protected function definitions(): array
    {
        return [...parent::definitions(), PushTransport::class => $this->transport];
    }

    public function testTellsTheAppTheKeyToSubscribeWith(): void
    {
        $config = self::json($this->request('GET', '/api/config', $this->auth()));
        self::assertIsArray($config['reminders']);
        self::assertIsString($config['reminders']['publicKey']);
        self::assertSame(65, strlen(Base64Url::decode($config['reminders']['publicKey']) ?? ''));
        // The same key every time: browsers subscribed with it.
        self::assertSame($config, self::json($this->request('GET', '/api/config', $this->auth())));
    }

    public function testKeepsOnlyPushServicesSubscriptions(): void
    {
        foreach (['http://fcm.googleapis.com/x', 'https://localhost/x', 'https://fcm.googleapis.com:8443/x', 'https://evil.example/googleapis.com'] as $endpoint) {
            $response = $this->subscribe(['endpoint' => $endpoint]);
            self::assertSame(422, $response->getStatusCode(), $endpoint);
            self::assertSame('endpoint', self::json($response)['field']);
        }
        self::assertSame('p256dh', self::json($this->subscribe(['p256dh' => Base64Url::encode(random_bytes(65))]))['field']);
        self::assertSame('auth', self::json($this->subscribe(['auth' => Base64Url::encode(random_bytes(8))]))['field']);
        self::assertSame(204, $this->subscribe()->getStatusCode());
        // Again, it replaces the device's.
        $this->subscribe(['endpoint' => self::ENDPOINT . '-2']);
        self::assertSame([self::ENDPOINT . '-2'], $this->column('SELECT endpoint FROM push_subscriptions'));
        self::assertSame([1], $this->column('SELECT COUNT(*) FROM push_subscriptions'));
        self::assertSame(204, $this->request('DELETE', '/api/push/subscription', $this->auth())->getStatusCode());
        self::assertSame([0], $this->column('SELECT COUNT(*) FROM push_subscriptions'));
    }

    public function testSendsADueTaskOnceToTheSpacesSubscribedDevices(): void
    {
        $this->subscribe();
        $now = (int) floor(microtime(true) * 1000);
        $this->push([
            self::change('c1', 'page1', 1, ['title' => 'Groceries', 'parent' => null], 'page'),
            self::change('c2', 'task1', 2, self::task('Buy milk', $now - 1000)),
            self::change('c3', 'task2', 3, self::task('Later', $now + 3_600_000)),
            self::change('c4', 'task3', 4, ['kind' => 'paragraph', 'page' => 'page1', 'remindAt' => $now - 1000, 'props' => []]),
        ]);

        self::assertSame(401, $this->request('GET', '/api/reminders/run')->getStatusCode());
        self::assertSame(401, $this->request('GET', '/api/reminders/run?token=wrong-but-long-enough')->getStatusCode());
        $run = $this->request('POST', '/api/reminders/run', ['Authorization' => 'Bearer ' . self::TOKEN]);
        self::assertSame(200, $run->getStatusCode(), (string) $run->getBody());
        self::assertSame(['reminders' => 1, 'sent' => 1, 'failed' => 0, 'emailed' => 0, 'update' => 'none', 'backup' => 'done'], self::json($run));
        self::assertCount(1, $this->transport->sent);
        self::assertSame(self::ENDPOINT, $this->transport->sent[0]['url']);
        self::assertSame(
            ['title' => 'Buy milk', 'body' => 'Groceries', 'url' => "/spaces/{$this->space}/pages/page1", 'tag' => "{$this->space}:task1"],
            json_decode($this->decrypt($this->transport->sent[0]['body']), true),
        );

        // Once: sent is sent.
        self::assertSame(['reminders' => 0, 'sent' => 0, 'failed' => 0, 'emailed' => 0, 'update' => 'none'], $this->runReminders());

        // A new time makes it due again; checked, it's gone.
        $this->push([self::change('c5', 'task1', 5, ['remindAt' => $now - 500])]);
        self::assertSame(1, $this->runReminders()['reminders']);
        $this->push([
            self::change('c6', 'task1', 6, ['remindAt' => $now - 400]),
            self::change('c7', 'task1', 7, ['props' => ['checked' => true]]),
        ]);
        self::assertSame(['reminders' => 0, 'sent' => 0, 'failed' => 0, 'emailed' => 0, 'update' => 'none'], $this->runReminders());
        self::assertSame(['task2'], $this->column('SELECT record_id FROM reminders'));
    }

    public function testSendsADueRowWithItsTitle(): void
    {
        $this->subscribe();
        $now = (int) floor(microtime(true) * 1000);
        $this->push([
            self::change('c1', 'db1', 1, ['title' => 'Meetings', 'parent' => null, 'kind' => 'database'], 'page'),
            self::change('c2', 'row1', 2, ['title' => 'Planning', 'parent' => 'db1', 'remindAt' => $now - 1000], 'page'),
            self::change('c3', 'row2', 3, ['title' => 'Review', 'parent' => 'db1', 'remindAt' => $now + 3_600_000], 'page'),
        ]);
        self::assertSame(['reminders' => 1, 'sent' => 1, 'failed' => 0, 'emailed' => 0, 'update' => 'none'], $this->runReminders());
        self::assertSame(
            ['title' => 'Planning', 'body' => '', 'url' => "/spaces/{$this->space}/pages/row1", 'tag' => "{$this->space}:row1"],
            json_decode($this->decrypt($this->transport->sent[0]['body']), true),
        );

        // Done, the device takes its time away, and it's gone.
        $this->push([self::change('c4', 'row2', 4, ['remindAt' => null], 'page')]);
        self::assertSame(['row1'], $this->column('SELECT record_id FROM reminders'));
    }

    public function testSendsAnEncryptedTaskSealedForTheDevicesToOpen(): void
    {
        $this->subscribe();
        $now = (int) floor(microtime(true) * 1000);
        $sealed = 'enc1:' . str_repeat('A', 60);
        // As a device of an encrypted account writes it: kind, props and content sealed, `task` and `checked` plain.
        $this->push([
            self::change('c1', 'page1', 1, ['title' => 'enc1:' . str_repeat('B', 40), 'parent' => null], 'page'),
            self::change('c2', 'task1', 2, [
                'kind' => 'enc1:' . str_repeat('C', 40),
                'props' => 'enc1:' . str_repeat('D', 40),
                'content' => 'enc1:' . str_repeat('E', 40),
                'page' => 'page1',
                'task' => true,
                'checked' => false,
                'remindAt' => $now - 1000,
                'remindText' => $sealed,
            ]),
            self::change('c3', 'task2', 3, ['kind' => 'enc1:' . str_repeat('F', 40), 'page' => 'page1', 'task' => true, 'checked' => true, 'remindAt' => $now - 1000]),
        ]);
        self::assertSame(['task1'], $this->column('SELECT record_id FROM reminders'));

        self::assertSame(['reminders' => 1, 'sent' => 1, 'failed' => 0, 'emailed' => 0, 'update' => 'none'], $this->runReminders());
        self::assertSame(
            ['sealed' => $sealed, 'space' => $this->space, 'record' => 'task1', 'url' => "/spaces/{$this->space}/pages/page1", 'tag' => "{$this->space}:task1"],
            json_decode($this->decrypt($this->transport->sent[0]['body']), true),
        );
    }

    public function testLeavesOutLateRemindersPagesInTheTrashAndGoneSubscriptions(): void
    {
        $this->subscribe();
        $now = (int) floor(microtime(true) * 1000);
        $this->push([
            self::change('c1', 'page1', 1, ['title' => 'Old', 'parent' => null], 'page'),
            self::change('c2', 'page2', 2, ['title' => 'Trashed', 'parent' => null, 'deleted' => true], 'page'),
            self::change('c3', 'task1', 3, self::task('Long ago', $now - 2 * 86_400_000)),
            self::change('c4', 'task2', 4, self::task('In the trash', $now - 1000, 'page2')),
        ]);
        self::assertSame(['reminders' => 0, 'sent' => 0, 'failed' => 0, 'emailed' => 0, 'update' => 'none'], $this->runReminders());

        $this->push([self::change('c5', 'task3', 5, self::task('Now', $now - 1000))]);
        $this->transport->status = 410;
        self::assertSame(['reminders' => 1, 'sent' => 0, 'failed' => 1, 'emailed' => 0, 'update' => 'none'], $this->runReminders());
        self::assertSame([0], $this->column('SELECT COUNT(*) FROM push_subscriptions'));
    }

    /** @return array<string, mixed> */
    private static function task(string $text, int $remindAt, string $page = 'page1'): array
    {
        return [
            'kind' => 'checkListItem',
            'page' => $page,
            'props' => ['checked' => false],
            'content' => [['type' => 'text', 'text' => $text, 'styles' => []]],
            'remindAt' => $remindAt,
        ];
    }

    /** @return array<mixed> */
    private function runReminders(): array
    {
        $run = self::json($this->request('GET', '/api/reminders/run', ['Authorization' => 'Bearer ' . self::TOKEN]));
        // The nightly backup's (NightlyBackupTest).
        unset($run['backup']);

        return $run;
    }

    /** @param array<string, string> $override */
    private function subscribe(array $override = []): ResponseInterface
    {
        return $this->request('PUT', '/api/push/subscription', $this->auth(), [
            'endpoint' => self::ENDPOINT,
            'p256dh' => Base64Url::encode($this->browser['public']),
            'auth' => Base64Url::encode($this->authSecret),
            ...$override,
        ]);
    }

    /** What the browser does with a message: RFC 8291's decryption, with its private key. */
    private function decrypt(string $body): string
    {
        $salt = substr($body, 0, 16);
        $serverPublic = substr($body, 21, ord($body[20]));
        $ciphertext = substr($body, 21 + strlen($serverPublic));
        $private = openssl_pkey_get_private($this->browser['private']);
        $public = EcKeys::publicKey($serverPublic);
        self::assertNotFalse($private);
        self::assertNotNull($public);
        $shared = EcKeys::sharedSecret($private, $public);
        $prkKey = hash_hmac('sha256', $shared, $this->authSecret, true);
        $ikm = hash_hmac('sha256', "WebPush: info\0" . $this->browser['public'] . $serverPublic . "\x01", $prkKey, true);
        $prk = hash_hmac('sha256', $ikm, $salt, true);
        $cek = substr(hash_hmac('sha256', "Content-Encoding: aes128gcm\0\x01", $prk, true), 0, 16);
        $nonce = substr(hash_hmac('sha256', "Content-Encoding: nonce\0\x01", $prk, true), 0, 12);
        $plain = openssl_decrypt(substr($ciphertext, 0, -16), 'aes-128-gcm', $cek, OPENSSL_RAW_DATA, $nonce, substr($ciphertext, -16));
        self::assertIsString($plain);
        self::assertStringEndsWith("\x02", $plain);

        return substr($plain, 0, -1);
    }

    /** @param list<string> $changes JSON */
    private function push(array $changes): void
    {
        $response = $this->request('POST', "/api/spaces/{$this->space}/changes", $this->auth(), body: '{"changes":[' . implode(',', $changes) . ']}');
        self::assertSame(200, $response->getStatusCode(), (string) $response->getBody());
    }

    /** @param array<string, mixed> $set */
    private static function change(string $id, string $record, int $wall, array $set, string $type = 'block'): string
    {
        return (string) json_encode([
            'id' => str_pad($id, 22, 'x'),
            'record' => $record,
            'type' => $type,
            'set' => $set,
            'hlc' => sprintf('%015d-0000-aaaaaaaaaaaaaaaa', $wall),
        ]);
    }

    /** @return array<string, string> */
    private function auth(): array
    {
        return ['Authorization' => "Bearer {$this->token}"];
    }
}

/** A push service that answers `status` and keeps what it was sent. */
final class FakeTransport implements PushTransport
{
    /** @var list<array{url: string, headers: array<string, string>, body: string}> */
    public array $sent = [];

    public int $status = 201;

    public function send(string $url, array $headers, string $body): int
    {
        $this->sent[] = ['url' => $url, 'headers' => $headers, 'body' => $body];

        return $this->status;
    }
}
