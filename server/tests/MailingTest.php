<?php

declare(strict_types=1);

namespace Sodeli\Tests;

use Psr\Http\Message\ResponseInterface;
use Sodeli\Config;
use Sodeli\DatabaseConfig;
use Sodeli\Mail\MailTransport;
use Sodeli\MailConfig;

/** The server's emails, sent where config.php names a sender: invitations, spaces shared, and reminders. */
final class MailingTest extends DatabaseTestCase
{
    private const string TOKEN = 'a-cron-token-of-some-length';

    private FakeMailTransport $mail;

    private string $admin;

    /** The changes pushed so far, which number the next. */
    private int $changes = 0;

    protected function setUp(): void
    {
        $this->mail = new FakeMailTransport();
        parent::setUp();
        $this->admin = $this->setUpAdmin();
    }

    protected function config(): Config
    {
        return new Config(
            false,
            new DatabaseConfig('127.0.0.1', 1, 'none', 'none', 'none'),
            cronToken: self::TOKEN,
            mail: new MailConfig('sodeli@example.com'),
        );
    }

    protected function definitions(): array
    {
        return [...parent::definitions(), MailTransport::class => $this->mail];
    }

    public function testTellsTheAppItSendsEmails(): void
    {
        self::assertTrue(self::json($this->as($this->admin, 'GET', '/api/config'))['mail']);
    }

    public function testEmailsAnInvitationsLinkInTheAdminsLanguage(): void
    {
        $response = $this->as($this->admin, 'POST', '/api/invitations', ['email' => 'Grace@Example.com'], ['Accept-Language' => 'de-CH,de;q=0.9']);

        self::assertSame(201, $response->getStatusCode(), (string) $response->getBody());
        $body = self::json($response);
        self::assertTrue($body['emailed']);
        self::assertIsString($body['url']);
        self::assertCount(1, $this->mail->sent);
        self::assertSame('grace@example.com', $this->mail->sent[0]->to);
        self::assertSame('Admin lädt dich zu Sodeli ein', $this->mail->sent[0]->subject);
        self::assertStringContainsString($body['url'] . "\n", $this->mail->sent[0]->body);
        // The address names it among the open invitations.
        $invitations = self::json($this->as($this->admin, 'GET', '/api/invitations'))['invitations'];
        self::assertIsArray($invitations);
        self::assertIsArray($invitations[0]);
        self::assertSame('grace@example.com', $invitations[0]['note']);

        // Without an address, nothing is sent; with a wrong one, nothing is made.
        self::assertFalse(self::json($this->as($this->admin, 'POST', '/api/invitations', ['note' => 'For Alan']))['emailed']);
        $wrong = $this->as($this->admin, 'POST', '/api/invitations', ['email' => 'not an address']);
        self::assertSame(422, $wrong->getStatusCode());
        self::assertSame('email', self::json($wrong)['field']);
        self::assertCount(1, $this->mail->sent);
        $open = self::json($this->as($this->admin, 'GET', '/api/invitations'))['invitations'];
        self::assertIsArray($open);
        self::assertCount(2, $open);

        // A failure leaves the link to pass on.
        $this->mail->failing = true;
        $log = ini_set('error_log', '/dev/null');
        try {
            $failed = $this->as($this->admin, 'POST', '/api/invitations', ['email' => 'alan@example.com']);
        } finally {
            ini_set('error_log', $log === false ? '' : $log);
        }
        self::assertSame(201, $failed->getStatusCode());
        self::assertFalse(self::json($failed)['emailed']);
    }

    public function testAnEmailedInvitationMakesAnAccountWithItsAddressAlone(): void
    {
        $url = self::json($this->as($this->admin, 'POST', '/api/invitations', ['email' => 'Grace@Example.com']))['url'];
        self::assertIsString($url);
        $token = basename($url);

        self::assertSame(['invitedBy' => 'Admin', 'email' => 'grace@example.com', 'confirm' => false], self::json($this->request('GET', "/api/join/{$token}")));
        self::assertSame(409, $this->request('POST', "/api/join/{$token}/code", json: ['email' => 'grace@example.com'])->getStatusCode());
        $other = $this->join($token, 'mallory@example.com');
        self::assertSame(422, $other->getStatusCode());
        self::assertSame('invitation-email', self::json($other)['error']);
        self::assertSame(201, $this->join($token, 'grace@example.com')->getStatusCode());
    }

    public function testAnInvitationWithoutAnAddressConfirmsOneByAnEmailedCode(): void
    {
        $url = self::json($this->as($this->admin, 'POST', '/api/invitations', ['note' => 'For Grace']))['url'];
        self::assertIsString($url);
        $token = basename($url);
        self::assertSame(['invitedBy' => 'Admin', 'email' => null, 'confirm' => true], self::json($this->request('GET', "/api/join/{$token}")));

        // Without a code, or with another address's, no account.
        self::assertSame('wrong-code', self::json($this->join($token, 'grace@example.com'))['error']);
        self::assertSame(204, $this->request('POST', "/api/join/{$token}/code", json: ['email' => 'Grace@Example.com'], headers: ['Accept-Language' => 'fr'])->getStatusCode());
        self::assertCount(1, $this->mail->sent);
        self::assertSame('grace@example.com', $this->mail->sent[0]->to);
        self::assertSame('Votre code pour rejoindre Sodeli', $this->mail->sent[0]->subject);
        $code = $this->codeOf($this->mail->sent[0]->body);
        self::assertSame('wrong-code', self::json($this->join($token, 'mallory@example.com', $code))['error']);

        self::assertSame(201, $this->join($token, 'grace@example.com', strtoupper($code))->getStatusCode());
    }

    public function testSaysWhenTheCodesEmailCouldntBeSent(): void
    {
        $url = self::json($this->as($this->admin, 'POST', '/api/invitations', ['note' => '']))['url'];
        self::assertIsString($url);
        $this->mail->failing = true;
        $log = ini_set('error_log', '/dev/null');
        try {
            $response = $this->request('POST', '/api/join/' . basename($url) . '/code', json: ['email' => 'grace@example.com']);
        } finally {
            ini_set('error_log', $log === false ? '' : $log);
        }

        self::assertSame(502, $response->getStatusCode());
        self::assertSame('mail-failed', self::json($response)['error']);
    }

    public function testAJoinCodeTakesFiveWrongTries(): void
    {
        $url = self::json($this->as($this->admin, 'POST', '/api/invitations', ['note' => '']))['url'];
        self::assertIsString($url);
        $token = basename($url);
        $this->request('POST', "/api/join/{$token}/code", json: ['email' => 'grace@example.com']);
        $code = $this->codeOf($this->mail->sent[0]->body);

        for ($i = 0; $i < 5; ++$i) {
            self::assertSame('wrong-code', self::json($this->join($token, 'grace@example.com', 'aaaaa-aaaaa'))['error']);
        }

        self::assertSame('wrong-code', self::json($this->join($token, 'grace@example.com', $code))['error']);
    }

    public function testEmailsAMemberTheSpaceSharedWithThem(): void
    {
        $grace = $this->setUpUser($this->admin, 'grace@example.com', 'Grace');
        $space = str_repeat('s', 22);
        $this->pushChange($this->admin, $space, $space, 'space', ['name' => 'Family']);
        // Grace's devices speak Italian.
        $this->pushChange($grace['token'], $this->personalSpace($grace['token']), 'settings', 'settings', ['language' => 'it']);

        $response = $this->as($this->admin, 'POST', "/api/spaces/{$space}/members", ['user' => $grace['id'], 'role' => 'editor'], ['Accept-Language' => 'de']);

        self::assertSame(204, $response->getStatusCode());
        self::assertCount(1, $this->mail->sent);
        self::assertSame(['grace@example.com', 'Grace', 'Admin ha condiviso «Family» con te'], [$this->mail->sent[0]->to, $this->mail->sent[0]->toName, $this->mail->sent[0]->subject]);
        self::assertStringContainsString("come editor. Appare nella barra laterale con la tua prossima sincronizzazione:\nhttps://sodeli.test/\n", $this->mail->sent[0]->body);
    }

    public function testEmailsRemindersToMembersWhoAskedForThem(): void
    {
        $grace = $this->setUpUser($this->admin, 'grace@example.com', 'Grace');
        $ada = $this->setUpUser($this->admin, 'ada@example.com', 'Ada');
        $space = str_repeat('s', 22);
        $this->pushChange($this->admin, $space, $space, 'space', ['name' => 'Family']);
        foreach ([$grace, $ada] as $user) {
            self::assertSame(204, $this->as($this->admin, 'POST', "/api/spaces/{$space}/members", ['user' => $user['id'], 'role' => 'editor'])->getStatusCode());
        }
        $this->mail->sent = [];
        // Grace asks for them, in French; Ada turned them off again; the admin never did.
        $this->pushChange($grace['token'], $this->personalSpace($grace['token']), 'settings', 'settings', ['emailReminders' => true, 'language' => 'fr']);
        $this->pushChange($ada['token'], $this->personalSpace($ada['token']), 'settings', 'settings', ['emailReminders' => false]);

        $now = (int) floor(microtime(true) * 1000);
        $this->pushChange($this->admin, $space, 'page1', 'page', ['title' => 'Groceries', 'parent' => null]);
        $this->pushChange($this->admin, $space, 'task1', 'block', [
            'kind' => 'checkListItem',
            'page' => 'page1',
            'props' => ['checked' => false],
            'content' => [['type' => 'text', 'text' => 'Buy milk', 'styles' => []]],
            'remindAt' => $now - 1000,
        ]);

        $run = self::json($this->request('GET', '/api/reminders/run', ['Authorization' => 'Bearer ' . self::TOKEN]));

        self::assertSame(['reminders' => 1, 'sent' => 0, 'failed' => 0, 'emailed' => 1, 'update' => 'none', 'backup' => 'done'], $run);
        self::assertCount(1, $this->mail->sent);
        self::assertSame(['grace@example.com', 'Rappel : Buy milk'], [$this->mail->sent[0]->to, $this->mail->sent[0]->subject]);
        self::assertStringContainsString("Dans « Groceries » :\nhttps://sodeli.test/spaces/{$space}/pages/page1\n", $this->mail->sent[0]->body);
    }

    private function personalSpace(string $token): string
    {
        $spaces = self::json($this->as($token, 'GET', '/api/spaces'))['spaces'];
        self::assertIsArray($spaces);
        self::assertIsArray($spaces[0]);
        self::assertTrue($spaces[0]['personal']);
        self::assertIsString($spaces[0]['id']);

        return $spaces[0]['id'];
    }

    /** @param array<string, mixed> $set */
    private function pushChange(string $token, string $space, string $record, string $type, array $set): void
    {
        $count = ++$this->changes;
        $response = $this->as($token, 'POST', "/api/spaces/{$space}/changes", ['changes' => [[
            'id' => str_pad("m{$count}", 22, 'x'),
            'record' => $record,
            'type' => $type,
            'set' => $set,
            'hlc' => sprintf('%015d-0000-%016d', $count, $count),
        ]]]);
        self::assertSame(200, $response->getStatusCode(), (string) $response->getBody());
    }

    private function codeOf(string $body): string
    {
        self::assertSame(1, preg_match('/^([a-z0-9]{5}-[a-z0-9]{5})$/m', $body, $match));

        return $match[1] ?? '';
    }

    private function join(string $token, string $email, ?string $code = null): ResponseInterface
    {
        return $this->request('POST', "/api/join/{$token}", json: [
            'email' => $email,
            'name' => 'Grace',
            'password' => 'another long password',
            'deviceName' => 'Phone',
            ...($code === null ? [] : ['code' => $code]),
        ]);
    }

    /**
     * @param array<string, mixed>  $json
     * @param array<string, string> $headers
     */
    private function as(string $token, string $method, string $path, ?array $json = null, array $headers = []): ResponseInterface
    {
        return $this->request($method, $path, ['Authorization' => "Bearer {$token}", ...$headers], $json);
    }
}
