<?php

declare(strict_types=1);

namespace Sodeli\Tests\Update;

use Sodeli\Config;
use Sodeli\DatabaseConfig;
use Sodeli\Mail\MailTransport;
use Sodeli\MailConfig;
use Sodeli\Paths;
use Sodeli\Tests\DatabaseTestCase;
use Sodeli\Tests\FakeMailTransport;

/** The admin's updates (/api/admin/server, /api/admin/update/…) and the cron's (/api/cron), on an installation. */
final class UpdateApiTest extends DatabaseTestCase
{
    private const string TOKEN = 'the-cron-token-of-the-tests';

    private FakeReleases $releases;

    private string $installation;

    private FakeMailTransport $mail;

    private string $admin;

    protected function setUp(): void
    {
        $this->mail = new FakeMailTransport();
        parent::setUp();
        mkdir($this->root . '/installation');
        $this->installation = (string) realpath($this->root . '/installation');
        $this->releases = new FakeReleases($this->root . '/releases');
        $this->releases->install('1.0.1', $this->installation);
        mkdir($this->installation . '/var/files', 0o777, true);
        $this->putInstallCode();
        $this->admin = $this->setUpAdmin();
    }

    protected function paths(): Paths
    {
        return new Paths($this->installation, $this->installation . '/versions/1.0.1');
    }

    protected function putInstallCode(): void
    {
        if (isset($this->installation)) {
            file_put_contents($this->installation . '/var/install-code-of-the-tests', self::INSTALL_CODE . "\n");
        }
    }

    protected function config(): Config
    {
        return new Config(
            false,
            new DatabaseConfig('127.0.0.1', 1, 'none', 'none', 'none'),
            cronToken: self::TOKEN,
            mail: new MailConfig('sodeli@example.com'),
            updateFeed: 'file://' . $this->releases->feed,
            updateKey: $this->releases->publicKey,
        );
    }

    protected function definitions(): array
    {
        return [...parent::definitions(), MailTransport::class => $this->mail];
    }

    public function testShowsTheAdminTheServer(): void
    {
        $status = $this->admin('GET', '/api/admin/server');

        self::assertSame('1.0.1', $status['version']);
        self::assertNull($status['obstacle']);
        self::assertSame('notify', $status['policy']);
        self::assertNull($status['available']);
        self::assertSame(['configured' => true, 'lastRunAt' => null, 'tokenInAddressAt' => null], $status['cron']);
        self::assertIsArray($status['requirements']);
    }

    public function testRefusesTheTokenInTheAddressAndTellsTheAdmin(): void
    {
        self::assertSame(401, $this->request('GET', '/api/cron?token=' . self::TOKEN)->getStatusCode());
        self::assertSame(401, $this->request('GET', '/api/cron?token=wrong-but-long-enough')->getStatusCode());

        $cron = $this->admin('GET', '/api/admin/server')['cron'];
        self::assertIsArray($cron);
        self::assertNull($cron['lastRunAt']);
        self::assertIsString($cron['tokenInAddressAt']);

        // Once the cron calls rightly, that's over.
        $this->request('GET', '/api/cron', ['Authorization' => 'Bearer ' . self::TOKEN]);
        $cron = $this->admin('GET', '/api/admin/server')['cron'];
        self::assertIsArray($cron);
        self::assertIsString($cron['lastRunAt']);
        self::assertNull($cron['tokenInAddressAt']);
    }

    public function testIsTheAdminsAlone(): void
    {
        $grace = $this->setUpUser($this->admin, 'grace@example.com', 'Grace');

        self::assertSame(403, $this->request('GET', '/api/admin/server', ['Authorization' => "Bearer {$grace['token']}"])->getStatusCode());
        self::assertSame(403, $this->request('POST', '/api/admin/update/start', ['Authorization' => "Bearer {$grace['token']}"])->getStatusCode());
    }

    public function testUpdatesByTheAdminsClicks(): void
    {
        $this->releases->publish('1.0.2');

        $checked = $this->admin('POST', '/api/admin/update/check');
        // The app shows it to the admin.
        self::assertSame('1.0.2', $this->admin('GET', '/api/config')['update']);
        self::assertSame(['version' => '1.0.2', 'notes' => 'https://example.com/v1.0.2', 'sameMajor' => true, 'problems' => []], $checked['available']);
        $started = $this->admin('POST', '/api/admin/update/start')['state'];
        self::assertIsArray($started);
        self::assertSame('download', $started['step']);
        self::assertSame(409, $this->request('POST', '/api/admin/update/start', $this->auth())->getStatusCode());
        for ($i = 0; $i < 10 && $this->admin('POST', '/api/admin/update/step')['state'] !== null; $i++) {
            // Step by step, as the app does.
        }

        self::assertSame("1.0.2\n", file_get_contents($this->installation . '/var/current'));
        self::assertContains('update_test', $this->column('SHOW TABLES'));
    }

    public function testInstallsBySelfOnTheCronWhenAutomatic(): void
    {
        $this->releases->publish('1.0.2');
        self::assertSame('automatic', $this->admin('PUT', '/api/admin/update/setting', ['policy' => 'automatic'])['policy']);

        $run = self::json($this->request('GET', '/api/cron', ['Authorization' => 'Bearer ' . self::TOKEN]));

        self::assertSame('updated', $run['update']);
        self::assertSame("1.0.2\n", file_get_contents($this->installation . '/var/current'));
        self::assertSame([], $this->mail->sent);
        $cron = $this->admin('GET', '/api/admin/server')['cron'];
        self::assertIsArray($cron);
        self::assertIsString($cron['lastRunAt']);
    }

    public function testTellsTheAdminsOnceWhenItOnlyNotifies(): void
    {
        $this->releases->publish('1.0.2');

        self::assertSame('checked', self::json($this->request('GET', '/api/reminders/run', ['Authorization' => 'Bearer ' . self::TOKEN]))['update']);
        self::assertCount(1, $this->mail->sent);
        self::assertSame('Sodeli 1.0.2 is out', $this->mail->sent[0]->subject);
        self::assertStringContainsString('https://sodeli.test/settings#server', $this->mail->sent[0]->body);
        self::assertFileDoesNotExist($this->installation . '/var/current');
        // Once: the cron checks again only hours later, and the admins heard of it.
        $this->request('GET', '/api/cron', ['Authorization' => 'Bearer ' . self::TOKEN]);
        self::assertCount(1, $this->mail->sent);
    }

    public function testWaitsForAClickForANewMajorVersion(): void
    {
        $this->releases->publish('2.0.0');
        $this->admin('PUT', '/api/admin/update/setting', ['policy' => 'automatic']);

        self::assertSame('checked', self::json($this->request('GET', '/api/cron', ['Authorization' => 'Bearer ' . self::TOKEN]))['update']);
        self::assertFileDoesNotExist($this->installation . '/var/current');
        $available = $this->admin('GET', '/api/admin/server')['available'];
        self::assertIsArray($available);
        self::assertFalse($available['sameMajor']);
    }

    public function testRefusesAnUnknownSetting(): void
    {
        self::assertSame(422, $this->request('PUT', '/api/admin/update/setting', $this->auth(), ['policy' => 'sometimes'])->getStatusCode());
    }

    public function testPausesTheApiWhileAReleaseMigratesThatAsksForIt(): void
    {
        file_put_contents($this->installation . '/var/maintenance', "1.0.2\n");

        $paused = $this->request('GET', '/api/spaces', $this->auth());
        self::assertSame(503, $paused->getStatusCode());
        self::assertSame('30', $paused->getHeaderLine('Retry-After'));
        self::assertSame(200, $this->request('GET', '/api/health')->getStatusCode());
        self::assertSame(200, $this->request('GET', '/api/admin/server', $this->auth())->getStatusCode());
    }

    /**
     * @param array<mixed>|null $json
     *
     * @return array<mixed>
     */
    private function admin(string $method, string $path, ?array $json = null): array
    {
        $response = $this->request($method, $path, $this->auth(), $json);
        self::assertSame(200, $response->getStatusCode(), (string) $response->getBody());

        return self::json($response);
    }

    /** @return array<string, string> */
    private function auth(): array
    {
        return ['Authorization' => "Bearer {$this->admin}"];
    }
}
