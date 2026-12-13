<?php

declare(strict_types=1);

namespace Sodeli\Tests;

use Psr\Http\Message\ResponseInterface;
use Sodeli\Backup\ServerBackup;

final class BackupTest extends DatabaseTestCase
{
    private string $admin;
    private string $space;

    protected function setUp(): void
    {
        parent::setUp();
        $this->admin = $this->setUpAdmin();
        $spaces = self::json($this->as($this->admin, 'GET', '/api/spaces'))['spaces'];
        self::assertIsArray($spaces);
        self::assertIsArray($spaces[0]);
        self::assertIsString($spaces[0]['id']);
        $this->space = $spaces[0]['id'];
        $this->push('c1', 'trip', 'page', ['title' => 'Trip', 'parent' => null], 1);
        $this->push('c2', 'b1', 'block', ['page' => 'trip', 'props' => ['url' => 'sodeli-file:' . self::file()]], 2);
        $upload = $this->request('PUT', "/api/spaces/{$this->space}/files/" . self::file(), [
            'Authorization' => "Bearer {$this->admin}",
            'Content-Type' => 'image/png',
            'X-File-Name' => 'tent.png',
        ], body: 'the tent');
        self::assertSame(200, $upload->getStatusCode());
        $versions = $this->as($this->admin, 'POST', "/api/spaces/{$this->space}/versions", ['versions' => [
            ['id' => str_pad('v1', 22, 'x'), 'page' => 'trip', 'madeAt' => 1_700_000_000_000, 'snapshot' => ['title' => 'Trip', 'blocks' => []]],
        ]]);
        self::assertSame(200, $versions->getStatusCode(), (string) $versions->getBody());
        self::assertSame(204, $this->as($this->admin, 'POST', '/api/auth/confirm', ['password' => 'a long password'])->getStatusCode());
    }

    public function testNeedsAFreshConfirmation(): void
    {
        $login = self::json($this->request('POST', '/api/auth/login', json: ['email' => 'admin@example.com', 'password' => 'a long password', 'deviceName' => 'Phone']));
        self::assertIsString($login['token']);
        $phone = $login['token'];

        foreach (['/api/admin/backup', '/api/admin/backup/tables/users', '/api/admin/backup/key', "/api/admin/backup/files/{$this->space}/" . self::file()] as $path) {
            $refused = $this->as($phone, 'GET', $path);
            self::assertSame(403, $refused->getStatusCode(), $path);
            self::assertSame('confirm-needed', self::json($refused)['error']);
        }
        self::assertSame(403, $this->as($phone, 'POST', '/api/auth/confirm', ['password' => 'a wrong password'])->getStatusCode());
        self::assertSame(403, $this->as($phone, 'GET', '/api/admin/backup')->getStatusCode());

        self::assertSame(204, $this->as($phone, 'POST', '/api/auth/confirm', ['password' => 'a long password'])->getStatusCode());
        self::assertSame(200, $this->as($phone, 'GET', '/api/admin/backup')->getStatusCode());

        // It lasts a while after its last use, then asks again.
        $this->pdo->exec('UPDATE devices SET confirmed_until = UTC_TIMESTAMP() - INTERVAL 1 SECOND');
        self::assertSame(403, $this->as($phone, 'GET', '/api/admin/backup')->getStatusCode());
    }

    public function testListsEveryVersionOfASpaceWithItsSnapshot(): void
    {
        $page = self::json($this->as($this->admin, 'GET', "/api/spaces/{$this->space}/versions?all=1"));

        self::assertNull($page['next']);
        self::assertIsArray($page['versions']);
        self::assertCount(1, $page['versions']);
        self::assertIsArray($page['versions'][0]);
        self::assertSame(['title' => 'Trip', 'blocks' => []], $page['versions'][0]['snapshot']);
        self::assertSame('Admin', $page['versions'][0]['author']);
    }

    public function testBacksUpTheServerAndRestoresItOntoAnEmptyOne(): void
    {
        $backup = self::json($this->as($this->admin, 'GET', '/api/admin/backup'));
        self::assertSame(array_keys(ServerBackup::TABLES), $backup['tables']);
        $tables = [];
        foreach (array_keys(ServerBackup::TABLES) as $table) {
            $tables[$table] = $this->fetch($table);
        }
        $file = $this->as($this->admin, 'GET', "/api/admin/backup/files/{$this->space}/" . self::file());
        self::assertSame('the tent', (string) $file->getBody());
        $key = self::json($this->as($this->admin, 'GET', '/api/admin/backup/key'))['key'];
        self::assertIsString($key);
        self::assertSame(trim((string) file_get_contents("{$this->root}/var/secret-key")), $key);

        // An empty server, of the same schema, with a key of its own.
        (new ServerBackup($this->pdo))->clear();
        unlink("{$this->root}/var/files/{$this->space}/" . self::file());
        unlink("{$this->root}/var/secret-key");
        $this->putInstallCode();

        self::assertSame(403, $this->request('POST', '/api/setup/restore/rows', ['X-Restore-Token' => str_repeat('x', 43)], ['table' => 'users', 'rows' => []])->getStatusCode());
        self::assertSame('schema-differs', self::json($this->request('POST', '/api/setup/restore', json: ['code' => self::INSTALL_CODE, 'migrations' => ['0001_create_users']]))['error']);
        self::assertSame('wrong-install-code', self::json($this->request('POST', '/api/setup/restore', json: ['code' => 'wrong', 'migrations' => $backup['migrations']]))['error']);
        $begin = $this->request('POST', '/api/setup/restore', json: ['code' => self::INSTALL_CODE, 'migrations' => $backup['migrations']]);
        self::assertSame(201, $begin->getStatusCode(), (string) $begin->getBody());
        $token = self::json($begin)['token'];
        self::assertIsString($token);
        foreach ($tables as $table => $rows) {
            $restored = $this->request('POST', '/api/setup/restore/rows', ['X-Restore-Token' => $token], ['table' => $table, 'rows' => $rows]);
            self::assertSame(204, $restored->getStatusCode(), "{$table}: " . $restored->getBody());
        }
        $put = $this->request('PUT', "/api/setup/restore/files/{$this->space}/" . self::file(), ['X-Restore-Token' => $token, 'Content-Type' => 'application/octet-stream'], body: 'the tent');
        self::assertSame(204, $put->getStatusCode());
        self::assertSame(422, $this->request('POST', '/api/setup/restore/key', ['X-Restore-Token' => $token], ['key' => 'not a key'])->getStatusCode());
        self::assertSame(204, $this->request('POST', '/api/setup/restore/key', ['X-Restore-Token' => $token], ['key' => $key])->getStatusCode());
        self::assertSame(trim((string) file_get_contents("{$this->root}/var/secret-key")), $key);
        self::assertSame(204, $this->request('POST', '/api/setup/restore/finish', ['X-Restore-Token' => $token])->getStatusCode());
        self::assertNull($this->installCodeFile());

        // The same server again: the admin's device still logged in, its pages, files and versions there. But for when
        // the device's fresh confirmation ends, which each request of the backup moves on (FreshConfirmation), a second
        // later when the clock ticks between them.
        $unconfirmed = static fn(array $rows): array => array_map(static function (mixed $row): mixed {
            if (is_array($row)) {
                unset($row['confirmed_until']);
            }

            return $row;
        }, $rows);
        foreach (array_keys(ServerBackup::TABLES) as $table) {
            self::assertSame($unconfirmed($tables[$table]), $unconfirmed($this->fetch($table)), $table);
        }
        $records = self::json($this->as($this->admin, 'GET', "/api/spaces/{$this->space}/records"))['records'];
        self::assertIsArray($records);
        self::assertCount(2, $records);
        self::assertSame('the tent', (string) $this->as($this->admin, 'GET', "/api/spaces/{$this->space}/files/" . self::file())->getBody());
        self::assertSame(409, $this->request('POST', '/api/setup/restore', json: ['code' => self::INSTALL_CODE, 'migrations' => $backup['migrations']])->getStatusCode());
        self::assertSame(403, $this->request('POST', '/api/setup/restore/finish', ['X-Restore-Token' => $token])->getStatusCode());
    }

    public function testRefusesRowsItDoesntKnow(): void
    {
        $migrations = self::json($this->as($this->admin, 'GET', '/api/admin/backup'))['migrations'];
        (new ServerBackup($this->pdo))->clear();
        $this->putInstallCode();
        $token = self::json($this->request('POST', '/api/setup/restore', json: ['code' => self::INSTALL_CODE, 'migrations' => $migrations]))['token'];
        self::assertIsString($token);

        $unknownTable = $this->request('POST', '/api/setup/restore/rows', ['X-Restore-Token' => $token], ['table' => 'throttle', 'rows' => []]);
        $unknownColumn = $this->request('POST', '/api/setup/restore/rows', ['X-Restore-Token' => $token], ['table' => 'users', 'rows' => [['id' => '1', 'evil' => 'x']]]);

        self::assertSame('table', self::json($unknownTable)['field']);
        self::assertSame('rows', self::json($unknownColumn)['field']);
    }

    public function testIsTheAdminsAlone(): void
    {
        $grace = $this->setUpUser($this->admin, 'grace@example.com', 'Grace');

        self::assertSame(403, $this->as($grace['token'], 'GET', '/api/admin/backup')->getStatusCode());
        self::assertSame(403, $this->as($grace['token'], 'GET', '/api/admin/backup/tables/users')->getStatusCode());
        self::assertSame(404, $this->as($this->admin, 'GET', '/api/admin/backup/tables/throttle')->getStatusCode());
        // A server with users can't be restored onto.
        self::assertSame('setup-done', self::json($this->request('POST', '/api/setup/restore', json: ['code' => self::INSTALL_CODE, 'migrations' => []]))['error']);
    }

    /** @return list<array<mixed>> every row of the table, a page at a time */
    private function fetch(string $table): array
    {
        $rows = [];
        $after = null;
        do {
            $page = self::json($this->as($this->admin, 'GET', "/api/admin/backup/tables/{$table}" . ($after === null ? '' : '?after=' . rawurlencode(json_encode($after, JSON_THROW_ON_ERROR)))));
            self::assertIsArray($page['rows']);
            foreach ($page['rows'] as $row) {
                self::assertIsArray($row);
                $rows[] = $row;
            }
            $after = $page['next'];
        } while ($after !== null);

        return $rows;
    }

    /** @param array<string, mixed> $fields */
    private function push(string $change, string $record, string $type, array $fields, int $time): void
    {
        $response = $this->as($this->admin, 'POST', "/api/spaces/{$this->space}/changes", ['changes' => [[
            'id' => str_pad($change, 22, 'x'),
            'record' => $record,
            'type' => $type,
            'set' => $fields,
            'hlc' => sprintf('%015d-0000-0000000000000001', $time),
        ]]]);
        self::assertSame(200, $response->getStatusCode(), (string) $response->getBody());
    }

    private static function file(): string
    {
        return str_pad('tent', 22, 'x');
    }

    /** @param array<mixed>|null $json */
    private function as(string $token, string $method, string $path, ?array $json = null): ResponseInterface
    {
        return $this->request($method, $path, ['Authorization' => "Bearer {$token}"], $json);
    }
}
