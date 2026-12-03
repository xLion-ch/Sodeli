<?php

declare(strict_types=1);

namespace Sodeli\Tests;

final class SetupTest extends DatabaseTestCase
{
    public function testIsNeededUntilTheAdminExists(): void
    {
        self::assertSame(['needed' => true, 'configured' => true, 'resetByEmail' => false], self::json($this->request('GET', '/api/setup')));

        $this->setUpAdmin();

        self::assertSame(['needed' => false, 'configured' => true, 'resetByEmail' => false], self::json($this->request('GET', '/api/setup')));
        self::assertNull($this->installCodeFile());
        self::assertSame([1], $this->column('SELECT is_admin FROM users'));
        self::assertCount(1, $this->column('SELECT id FROM devices'));
    }

    public function testAnswersTheAdminAndATokenThatIsStoredOnlyAsItsHash(): void
    {
        $response = $this->request('POST', '/api/setup', json: $this->input());

        self::assertSame(201, $response->getStatusCode());
        $json = self::json($response);
        self::assertSame(['id' => 1, 'email' => 'admin@example.com', 'name' => 'Ada', 'isAdmin' => true, 'twoFactor' => false], $json['user']);
        self::assertIsString($json['token']);
        self::assertSame([hash('sha256', $json['token'])], $this->column('SELECT token_hash FROM devices'));
    }

    public function testRefusesAWrongCode(): void
    {
        $response = $this->request('POST', '/api/setup', json: ['code' => 'wrong'] + $this->input());

        self::assertSame(403, $response->getStatusCode());
        self::assertSame('wrong-install-code', self::json($response)['error']);
        self::assertSame([], $this->column('SELECT id FROM users'));
    }

    public function testHappensOnce(): void
    {
        $this->setUpAdmin();

        $response = $this->request('POST', '/api/setup', json: ['email' => 'second@example.com'] + $this->input());

        self::assertSame(409, $response->getStatusCode());
        self::assertSame('setup-done', self::json($response)['error']);
    }

    public function testNamesTheFieldAtFault(): void
    {
        foreach (['email' => 'no address', 'password' => 'short', 'name' => '  ', 'deviceName' => null] as $field => $value) {
            $response = $this->request('POST', '/api/setup', json: [$field => $value] + $this->input());

            self::assertSame(422, $response->getStatusCode(), $field);
            self::assertSame(['error' => 'invalid', 'field' => $field], array_intersect_key(self::json($response), ['error' => 1, 'field' => 1]));
        }
    }

    public function testLowerCasesTheAddress(): void
    {
        $this->request('POST', '/api/setup', json: ['email' => ' Ada@Example.COM '] + $this->input());

        self::assertSame(['ada@example.com'], $this->column('SELECT email FROM users'));
    }

    public function testMakesTheInstallCodeWhileTheAdminIsMissing(): void
    {
        unlink((string) $this->installCodeFile());

        $this->request('GET', '/api/setup');

        $file = $this->installCodeFile();
        self::assertIsString($file);
        self::assertMatchesRegularExpression('/\/var\/install-code-[0-9a-f]{32}$/', $file);
        $code = strtok((string) file_get_contents($file), "\n");
        self::assertIsString($code);
        self::assertMatchesRegularExpression('/^([A-Z2-9]{5}-){4}[A-Z2-9]{5}$/', $code);
        self::assertSame(403, $this->request('POST', '/api/setup/code', json: ['code' => self::INSTALL_CODE])->getStatusCode());
        // Without regard to case, spaces or dashes.
        self::assertSame(204, $this->request('POST', '/api/setup/code', json: ['code' => strtolower(str_replace('-', ' ', $code))])->getStatusCode());
    }

    public function testMigratesAnEmptyDatabaseAsTheAdminIsMade(): void
    {
        $this->pdo->exec('SET FOREIGN_KEY_CHECKS = 0');
        foreach ($this->column('SHOW TABLES') as $table) {
            self::assertIsString($table);
            $this->pdo->exec("DROP TABLE `{$table}`");
        }
        $this->pdo->exec('SET FOREIGN_KEY_CHECKS = 1');

        self::assertSame(['needed' => true, 'configured' => true, 'resetByEmail' => false], self::json($this->request('GET', '/api/setup')));
        $this->setUpAdmin();

        self::assertSame([1], $this->column('SELECT is_admin FROM users'));
    }

    public function testChecksTheCodeAloneOnlyWhileTheAdminIsMissing(): void
    {
        self::assertSame(204, $this->request('POST', '/api/setup/code', json: ['code' => self::INSTALL_CODE])->getStatusCode());
        $this->setUpAdmin();

        self::assertSame(409, $this->request('POST', '/api/setup/code', json: ['code' => self::INSTALL_CODE])->getStatusCode());
    }

    /** @return array<string, string> */
    private function input(): array
    {
        return [
            'code' => self::INSTALL_CODE,
            'email' => 'admin@example.com',
            'name' => 'Ada',
            'password' => 'a long password',
            'deviceName' => 'Firefox · macOS',
        ];
    }
}
