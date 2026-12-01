<?php

declare(strict_types=1);

namespace Sodeli\Tests;

use Sodeli\Account\Passwords;
use Sodeli\Config;
use Sodeli\Database\ConnectionFactory;
use Sodeli\Database\Migrator;
use Sodeli\DatabaseConfig;

/**
 * Runs requests through the whole app with a real database: CI's MySQL service, or compose.yaml's locally. Every
 * test starts from an empty database with every migration applied. Skipped without SODELI_TEST_DSN (README.md).
 */
abstract class DatabaseTestCase extends AppTestCase
{
    protected const string SETUP_CODE = 'the-setup-code-of-the-tests';

    protected \PDO $pdo;

    protected function setUp(): void
    {
        $dsn = getenv('SODELI_TEST_DSN');
        if (!is_string($dsn) || $dsn === '') {
            self::markTestSkipped('SODELI_TEST_DSN is not set (see README.md)');
        }
        parent::setUp();
        $this->pdo = ConnectionFactory::connect($dsn, (string) getenv('SODELI_TEST_DB_USER'), (string) getenv('SODELI_TEST_DB_PASSWORD'));
        $this->dropTables();
        (new Migrator($this->pdo, dirname(__DIR__) . '/migrations'))->migrate();
    }

    protected function tearDown(): void
    {
        if (isset($this->pdo)) {
            $this->dropTables();
            parent::tearDown();
        }
    }

    protected function config(): Config
    {
        return new Config(false, new DatabaseConfig('127.0.0.1', 1, 'none', 'none', 'none'), self::SETUP_CODE);
    }

    protected function definitions(): array
    {
        // The cheapest hashes either algorithm allows: the tests check logins, not the hashes' strength.
        $cheap = defined('PASSWORD_ARGON2ID') ? ['memory_cost' => 1024, 'time_cost' => 1, 'threads' => 1] : ['cost' => 4];

        return [\PDO::class => $this->pdo, Passwords::class => new Passwords($cheap)];
    }

    /** Makes the admin through the API, and answers its token. */
    protected function setUpAdmin(string $email = 'admin@example.com', string $password = 'a long password'): string
    {
        $response = $this->request('POST', '/api/setup', json: [
            'code' => self::SETUP_CODE,
            'email' => $email,
            'name' => 'Admin',
            'password' => $password,
            'deviceName' => 'Test',
        ]);
        self::assertSame(201, $response->getStatusCode(), (string) $response->getBody());
        $token = self::json($response)['token'] ?? null;
        self::assertIsString($token);

        return $token;
    }

    /**
     * Makes another account through the admin's invitation, and answers its id and token.
     *
     * @return array{id: int, token: string}
     */
    protected function setUpUser(string $admin, string $email, string $name): array
    {
        $url = self::json($this->request('POST', '/api/invitations', ['Authorization' => "Bearer {$admin}"], ['note' => '']))['url'];
        self::assertIsString($url);
        $response = $this->request('POST', '/api/join/' . basename($url), json: [
            'email' => $email,
            'name' => $name,
            'password' => 'another long password',
            'deviceName' => 'Test',
        ]);
        self::assertSame(201, $response->getStatusCode(), (string) $response->getBody());
        $body = self::json($response);
        self::assertIsArray($body['user']);
        self::assertIsInt($body['user']['id']);
        self::assertIsString($body['token']);

        return ['id' => $body['user']['id'], 'token' => $body['token']];
    }

    /** @return list<mixed> */
    protected function column(string $sql): array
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
