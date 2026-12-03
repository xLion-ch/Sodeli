<?php

declare(strict_types=1);

namespace Sodeli\Tests;

use Sodeli\Config;
use Sodeli\Database\ConnectionFactory;
use Sodeli\Install\InstallCode;
use Sodeli\Mail\MailTransport;

/** The installer, as the server runs without config.php (Kernel::createInstaller). */
final class InstallTest extends AppTestCase
{
    private FakeMailTransport $mail;

    private string $code;

    protected function setUp(): void
    {
        parent::setUp();
        $this->mail = new FakeMailTransport();
        file_put_contents($this->root . '/ui/index.html', '<!doctype html><div id="root"></div>');
        rmdir($this->root . '/migrations');
        symlink(dirname(__DIR__) . '/migrations', $this->root . '/migrations');
        // No network: GitHub's feed is a folder that isn't there.
        putenv('SODELI_UPDATE_FEED=file://' . $this->root . '/no-feed');
        $this->request('GET', '/api/setup');
        $code = strtok((string) file_get_contents((string) $this->installCodeFile()), "\n");
        self::assertIsString($code);
        $this->code = $code;
    }

    protected function tearDown(): void
    {
        putenv('SODELI_UPDATE_FEED');
        if (isset($this->pdo)) {
            $this->dropTables();
        }
        @chmod($this->root, 0o777);
        parent::tearDown();
    }

    protected function installer(): bool
    {
        return true;
    }

    protected function definitions(): array
    {
        return [MailTransport::class => $this->mail];
    }

    public function testStartsWithTheInstallCodeForWhoeverReadsTheServersFiles(): void
    {
        self::assertSame(['needed' => true, 'configured' => false], self::json($this->request('GET', '/api/setup')));
        self::assertMatchesRegularExpression('/^([A-Z2-9]{5}-){4}[A-Z2-9]{5}$/', $this->code);
        $file = $this->installCodeFile();
        self::assertIsString($file);
        // In a file whose name nobody can guess, only for the server's user to read.
        self::assertMatchesRegularExpression('/\/var\/install-code-[0-9a-f]{32}$/', $file);
        self::assertSame(0o600, fileperms($file) & 0o777);
        // The same code on every visit.
        $this->request('GET', '/api/setup');
        self::assertSame([$file], $this->paths()->installCodes());
        self::assertSame($this->code, strtok((string) file_get_contents($file), "\n"));
    }

    public function testRenamesTheInstallCodeAsServersNamedItBefore(): void
    {
        $file = (string) $this->installCodeFile();
        rename($file, $this->root . '/var/install-code');

        $this->request('GET', '/api/setup');

        self::assertFileDoesNotExist($this->root . '/var/install-code');
        $renamed = $this->installCodeFile();
        self::assertIsString($renamed);
        self::assertNotSame($file, $renamed);
        self::assertSame(204, $this->request('POST', '/api/setup/code', json: ['code' => $this->code])->getStatusCode());
    }

    public function testRefusesEveryStepWithoutTheCode(): void
    {
        foreach (['code', 'check', 'database', 'mail', 'config'] as $step) {
            $response = $this->request('POST', "/api/setup/{$step}", json: ['code' => 'AAAAA-AAAAA-AAAAA-AAAAA-AAAAA']);
            self::assertSame(403, $response->getStatusCode(), $step);
            self::assertSame('wrong-install-code', self::json($response)['error']);
        }
        self::assertSame(204, $this->request('POST', '/api/setup/code', json: ['code' => $this->code])->getStatusCode());
    }

    public function testSlowsDownGuessingTheCode(): void
    {
        for ($i = 0; $i < InstallCode::MAX_FAILURES; $i++) {
            $this->request('POST', '/api/setup/code', json: ['code' => "guess {$i}"], server: ['REMOTE_ADDR' => '192.0.2.1']);
        }

        self::assertSame(429, $this->request('POST', '/api/setup/code', json: ['code' => $this->code], server: ['REMOTE_ADDR' => '192.0.2.1'])->getStatusCode());
        self::assertSame(204, $this->request('POST', '/api/setup/code', json: ['code' => $this->code], server: ['REMOTE_ADDR' => '192.0.2.2'])->getStatusCode());
    }

    public function testServesTheAppAndTheInstallerAlone(): void
    {
        self::assertSame(200, $this->request('GET', '/settings')->getStatusCode());
        self::assertSame(200, $this->request('GET', '/api/health')->getStatusCode());
        self::assertSame(404, $this->request('GET', '/api/auth/me')->getStatusCode());
        self::assertSame(404, $this->request('GET', '/api/cron?token=anything-long-enough')->getStatusCode());
    }

    public function testChecksTheWebspaceAndWritesAProbeForTheBrowser(): void
    {
        $result = self::json($this->request('POST', '/api/setup/check', json: ['code' => $this->code]));

        self::assertIsArray($result['checks']);
        $levels = array_column($result['checks'], 'level', 'id');
        self::assertSame('ok', $levels['php']);
        self::assertSame('ok', $levels['var-writable']);
        self::assertSame('ok', $levels['https']);
        self::assertSame('warning', $levels['github']);
        // In a repository's server/, not an installation: no updates.
        self::assertSame('warning', $levels['versions-writable']);
        self::assertIsArray($result['probe']);
        self::assertIsString($result['probe']['path']);
        self::assertStringStartsWith('/var/probe-', $result['probe']['path']);
        self::assertSame($result['probe']['contents'], file_get_contents($this->root . $result['probe']['path']));
        // The previous probe goes with the next check.
        $this->request('POST', '/api/setup/check', json: ['code' => $this->code]);
        self::assertFileDoesNotExist($this->root . $result['probe']['path']);
    }

    public function testSendsATestEmail(): void
    {
        $input = ['code' => $this->code, 'to' => 'ada@example.com', 'mail' => self::mailInput()];

        self::assertSame(['ok' => true], self::json($this->request('POST', '/api/setup/mail', json: $input)));
        self::assertSame('ada@example.com', $this->mail->sent[0]->to);
        $this->mail->failing = true;
        self::assertSame(['ok' => false, 'detail' => 'SMTP connect() failed.'], self::json($this->request('POST', '/api/setup/mail', json: $input)));
        $wrong = $this->request('POST', '/api/setup/mail', json: ['mail' => ['port' => 0] + self::mailInput()] + $input);
        self::assertSame('mail.port', self::json($wrong)['field']);
    }

    public function testChecksTheDatabase(): void
    {
        $database = $this->database();

        self::assertSame('empty', self::json($this->request('POST', '/api/setup/database', json: ['code' => $this->code, 'database' => $database]))['state']);
        $wrong = self::json($this->request('POST', '/api/setup/database', json: ['code' => $this->code, 'database' => ['password' => 'wrong'] + $database]));
        self::assertSame([false, 'database-unreachable'], [$wrong['ok'], $wrong['error']]);
        $this->pdo->exec('CREATE TABLE wp_posts (id INT)');
        $taken = self::json($this->request('POST', '/api/setup/database', json: ['code' => $this->code, 'database' => $database]));
        self::assertSame(['ok' => false, 'error' => 'database-not-empty', 'detail' => 'wp_posts'], $taken);
    }

    public function testWritesConfigPhpAndMigratesTheDatabase(): void
    {
        $token = str_repeat('t', 40);
        $response = $this->request('POST', '/api/setup/config', json: [
            'code' => $this->code,
            'database' => $this->database(),
            'mail' => self::mailInput(),
            'cronToken' => $token,
            'updates' => 'automatic',
        ]);

        self::assertSame(['written' => true], self::json($response));
        self::assertSame(0o600, fileperms($this->root . '/config.php') & 0o777);
        $config = Config::fromFile($this->root . '/config.php');
        self::assertSame($token, $config->cronToken);
        self::assertSame('sodeli@example.com', $config->mail?->from);
        self::assertSame($this->database()['name'], $config->db->name);
        self::assertContains('users', $this->column('SHOW TABLES'));
        self::assertSame(['policy' => 'automatic'], json_decode((string) file_get_contents($this->root . '/var/update/settings.json'), true));
        // Never over a config.php that's there.
        $again = self::json($this->request('POST', '/api/setup/config', json: ['code' => $this->code, 'database' => $this->database(), 'mail' => null, 'cronToken' => $token, 'updates' => 'off']));
        self::assertFalse($again['written']);
        self::assertSame($token, Config::fromFile($this->root . '/config.php')->cronToken);
    }

    public function testHandsConfigPhpOverWhenItCantWriteIt(): void
    {
        chmod($this->root, 0o555);

        $result = self::json($this->request('POST', '/api/setup/config', json: [
            'code' => $this->code,
            'database' => $this->database(),
            'mail' => null,
            'cronToken' => str_repeat('t', 40),
            'updates' => 'notify',
        ]));

        self::assertFalse($result['written']);
        self::assertIsString($result['config']);
        self::assertStringContainsString("'cron_token' => 'tttttttttttttttttttttttttttttttttttttttt'", $result['config']);
        self::assertFileDoesNotExist($this->root . '/config.php');
    }

    public function testRefusesATokenTooShortAndAnUnknownUpdateSetting(): void
    {
        $input = ['code' => $this->code, 'database' => ['host' => 'h', 'port' => 3306, 'name' => 'n', 'user' => 'u', 'password' => ''], 'mail' => null];

        self::assertSame('cronToken', self::json($this->request('POST', '/api/setup/config', json: $input + ['cronToken' => 'short', 'updates' => 'off']))['field']);
        self::assertSame('updates', self::json($this->request('POST', '/api/setup/config', json: $input + ['cronToken' => str_repeat('t', 32), 'updates' => 'sometimes']))['field']);
    }

    private \PDO $pdo;

    /** @return array{host: string, port: int, name: string, user: string, password: string} the tests' database, emptied */
    private function database(): array
    {
        $dsn = getenv('SODELI_TEST_DSN');
        if (!is_string($dsn) || $dsn === '') {
            self::markTestSkipped('SODELI_TEST_DSN is not set (see README.md)');
        }
        preg_match_all('/(host|port|dbname)=([^;]+)/', $dsn, $parts, PREG_SET_ORDER);
        $values = array_column($parts, 2, 1);
        $user = (string) getenv('SODELI_TEST_DB_USER');
        $password = (string) getenv('SODELI_TEST_DB_PASSWORD');
        if (!isset($this->pdo)) {
            $this->pdo = ConnectionFactory::connect($dsn, $user, $password);
            $this->dropTables();
        }

        return ['host' => $values['host'] ?? '127.0.0.1', 'port' => (int) ($values['port'] ?? 3306), 'name' => $values['dbname'] ?? '', 'user' => $user, 'password' => $password];
    }

    /** @return array<string, mixed> */
    private static function mailInput(): array
    {
        return ['from' => 'sodeli@example.com', 'fromName' => 'Sodeli', 'host' => 'smtp.example.com', 'port' => 587, 'encryption' => 'tls', 'username' => 'sodeli', 'password' => 'secret'];
    }

    /** @return list<mixed> */
    private function column(string $sql): array
    {
        $statement = $this->pdo->query($sql);
        self::assertNotFalse($statement);

        return array_values($statement->fetchAll(\PDO::FETCH_COLUMN));
    }

    private function dropTables(): void
    {
        $this->pdo->exec('SET FOREIGN_KEY_CHECKS = 0');
        foreach ($this->column('SHOW TABLES') as $table) {
            self::assertIsString($table);
            $this->pdo->exec("DROP TABLE `{$table}`");
        }
        $this->pdo->exec('SET FOREIGN_KEY_CHECKS = 1');
    }
}
