<?php

declare(strict_types=1);

namespace Sodeli\Tests;

use Psr\Http\Message\ResponseInterface;
use Sodeli\Account\SecretKey;
use Sodeli\Account\TwoFactor;
use Sodeli\Backup\HourlyBackup;
use Sodeli\Backup\ServerBackup;
use Sodeli\BackupDavConfig;
use Sodeli\Config;
use Sodeli\DatabaseConfig;
use Sodeli\Paths;

/** The backup the cron makes each hour (Backup\HourlyBackup), and its WebDAV (Backup\BackupDav). */
final class HourlyBackupTest extends DatabaseTestCase
{
    private const string TOKEN = 'the-cron-token-of-the-tests';
    private const string PASSWORD = 'the webdav password of the tests';

    private string $admin;
    private string $space;
    private bool $webdav = true;

    protected function setUp(): void
    {
        parent::setUp();
        $this->admin = $this->setUpAdmin();
        $spaces = self::json($this->request('GET', '/api/spaces', ['Authorization' => "Bearer {$this->admin}"]))['spaces'];
        self::assertIsArray($spaces);
        self::assertIsArray($spaces[0]);
        self::assertIsString($spaces[0]['id']);
        $this->space = $spaces[0]['id'];
        $upload = $this->request('PUT', "/api/spaces/{$this->space}/files/" . self::file(), [
            'Authorization' => "Bearer {$this->admin}",
            'Content-Type' => 'image/png',
            'X-File-Name' => 'tent.png',
        ], body: 'the tent');
        self::assertSame(200, $upload->getStatusCode(), (string) $upload->getBody());
    }

    protected function config(): Config
    {
        return new Config(
            false,
            new DatabaseConfig('127.0.0.1', 1, 'none', 'none', 'none'),
            cronToken: self::TOKEN,
            backupDav: $this->webdav ? new BackupDavConfig('nas', self::PASSWORD) : null,
        );
    }

    public function testTheCronBacksUpEveryTableAsTheAdminsBackupHasIt(): void
    {
        $cron = $this->request('POST', '/api/cron', ['Authorization' => 'Bearer ' . self::TOKEN]);
        self::assertSame(200, $cron->getStatusCode(), (string) $cron->getBody());
        self::assertSame('done', self::json($cron)['backup']);

        $current = "{$this->root}/var/backup/current";
        $manifest = json_decode((string) file_get_contents("{$current}/sodeli-backup.json"), true);
        self::assertIsArray($manifest);
        self::assertSame(['sodeli-backup', 1, 'server', array_keys(ServerBackup::TABLES)], [$manifest['format'], $manifest['version'], $manifest['kind'], $manifest['tables']]);
        self::assertSame((new ServerBackup($this->pdo))->migrations(), $manifest['migrations']);
        $backup = new ServerBackup($this->pdo);
        foreach (array_keys(ServerBackup::TABLES) as $table) {
            $rows = [];
            $after = null;
            do {
                $page = $backup->rows($table, $after);
                array_push($rows, ...$page['rows']);
                $after = $page['next'];
            } while ($after !== null);
            self::assertSame($rows, json_decode((string) file_get_contents("{$current}/tables/{$table}.json"), true, flags: JSON_THROW_ON_ERROR), $table);
        }
        self::assertDirectoryDoesNotExist("{$this->root}/var/backup/next");

        // Once an hour.
        self::assertSame('none', self::json($this->request('POST', '/api/cron', ['Authorization' => 'Bearer ' . self::TOKEN]))['backup']);
    }

    public function testGoesOnWhereItStoppedAndStartsOverTheNextHour(): void
    {
        $hourly = new HourlyBackup(new ServerBackup($this->pdo), new Paths($this->root), new TwoFactor($this->pdo, SecretKey::load(new Paths($this->root))));
        $start = new \DateTimeImmutable('2026-12-05 14:01');

        self::assertSame('under-way', $hourly->run(time(), $start));
        self::assertNull($hourly->current());
        // A call that stopped halfway through a table: what it wrote after the state's offset goes.
        file_put_contents("{$this->root}/var/backup/next/tables/users.json", '[{"half":');
        self::assertSame('done', $hourly->run(time() + 20, $start));
        self::assertNotNull($hourly->current());
        self::assertIsArray(json_decode((string) file_get_contents("{$this->root}/var/backup/current/tables/users.json"), true));
        self::assertSame('none', $hourly->run(time() + 20, $start->modify('+58 minutes')));

        $this->pdo->exec("UPDATE users SET name = 'Renamed'");
        self::assertSame('done', $hourly->run(time() + 20, $start->modify('+1 hour')));
        self::assertStringContainsString('Renamed', (string) file_get_contents("{$this->root}/var/backup/current/tables/users.json"));
        self::assertStringContainsString('2026-12-0', (string) file_get_contents("{$this->root}/var/backup/current/sodeli-backup.json"));
    }

    public function testHoldsNoSecondFactorsSecretInTheClear(): void
    {
        $this->pdo->exec("UPDATE users SET totp_secret = 'JBSWY3DPEHPK3PXP'");

        $this->request('POST', '/api/cron', ['Authorization' => 'Bearer ' . self::TOKEN]);

        $users = (string) file_get_contents("{$this->root}/var/backup/current/tables/users.json");
        self::assertStringNotContainsString('JBSWY3DPEHPK3PXP', $users);
        $sealed = $this->column('SELECT totp_sealed FROM users');
        self::assertIsString($sealed[0]);
        self::assertStringContainsString($sealed[0], $users);
        self::assertSame('JBSWY3DPEHPK3PXP', SecretKey::load(new Paths($this->root))->open($sealed[0]));
    }

    public function testServesTheBackupByWebDavReadOnly(): void
    {
        $this->request('POST', '/api/cron', ['Authorization' => 'Bearer ' . self::TOKEN]);

        self::assertSame(401, $this->dav('PROPFIND', '/backup/', null)->getStatusCode());
        self::assertSame(401, $this->dav('PROPFIND', '/backup/', 'a wrong password, long')->getStatusCode());
        self::assertStringStartsWith('Basic', $this->dav('GET', '/backup/sodeli-backup.json', null)->getHeaderLine('WWW-Authenticate'));

        $root = $this->dav('PROPFIND', '/backup/', headers: ['Depth' => '1']);
        self::assertSame(207, $root->getStatusCode());
        self::assertSame(['/backup/', '/backup/sodeli-backup.json', '/backup/tables/', '/backup/files/', '/backup/secret-key'], self::hrefs($root));
        self::assertSame(file_get_contents("{$this->root}/var/secret-key"), (string) $this->dav('GET', '/backup/secret-key')->getBody());
        self::assertSame(['/backup/files/', "/backup/files/{$this->space}/"], self::hrefs($this->dav('PROPFIND', '/backup/files/', headers: ['Depth' => '1'])));
        $space = (string) $this->dav('PROPFIND', "/backup/files/{$this->space}/", headers: ['Depth' => '1'])->getBody();
        self::assertStringContainsString("/backup/files/{$this->space}/" . self::file(), $space);
        self::assertStringContainsString('<d:getcontentlength>8</d:getcontentlength>', $space);
        self::assertCount(1 + count(ServerBackup::TABLES), self::hrefs($this->dav('PROPFIND', '/backup/tables/', headers: ['Depth' => '1'])));

        $users = $this->dav('GET', '/backup/tables/users.json');
        self::assertSame(200, $users->getStatusCode());
        self::assertSame(file_get_contents("{$this->root}/var/backup/current/tables/users.json"), (string) $users->getBody());
        $file = $this->dav('GET', "/backup/files/{$this->space}/" . self::file());
        self::assertSame('the tent', (string) $file->getBody());
        self::assertSame(304, $this->dav('GET', "/backup/files/{$this->space}/" . self::file(), headers: ['If-None-Match' => $file->getHeaderLine('ETag')])->getStatusCode());
        self::assertSame('', (string) $this->dav('HEAD', '/backup/tables/users.json')->getBody());

        foreach (['PUT', 'DELETE', 'MKCOL', 'MOVE', 'COPY', 'PROPPATCH', 'LOCK', 'POST'] as $method) {
            self::assertSame(405, $this->dav($method, "/backup/files/{$this->space}/" . self::file())->getStatusCode(), $method);
        }
        self::assertSame('the tent', file_get_contents("{$this->root}/var/files/{$this->space}/" . self::file()));
        foreach (['/backup/tables/throttle.json', '/backup/files/../../config.php', '/backup/files/%2e%2e/backup/state.json', '/backup/state.json', '/backup/tables/../state.json'] as $path) {
            self::assertSame(404, $this->dav('GET', $path)->getStatusCode(), $path);
        }
    }

    public function testHasNoWebDavWithoutALogin(): void
    {
        $this->webdav = false;

        self::assertSame(404, $this->dav('PROPFIND', '/backup/')->getStatusCode());
        self::assertSame(404, $this->dav('GET', '/backup/sodeli-backup.json')->getStatusCode());
    }

    public function testCountsWrongPasswordsByAddress(): void
    {
        for ($i = 0; $i < 20; $i++) {
            self::assertSame(401, $this->dav('PROPFIND', '/backup/', 'a wrong password, long')->getStatusCode());
        }

        self::assertSame(401, $this->dav('PROPFIND', '/backup/')->getStatusCode());
    }

    /**
     * @param array<string, string> $headers
     */
    private function dav(string $method, string $path, ?string $password = self::PASSWORD, array $headers = []): ResponseInterface
    {
        if ($password !== null) {
            $headers['Authorization'] = 'Basic ' . base64_encode("nas:{$password}");
        }

        return $this->request($method, $path, $headers, server: ['REMOTE_ADDR' => '203.0.113.7']);
    }

    /** @return list<string> */
    private static function hrefs(ResponseInterface $response): array
    {
        preg_match_all('#<d:href>([^<]*)</d:href>#', (string) $response->getBody(), $matches);

        return array_map(rawurldecode(...), $matches[1]);
    }

    private static function file(): string
    {
        return str_pad('tent', 22, 'x');
    }
}
