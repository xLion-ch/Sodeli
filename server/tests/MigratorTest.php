<?php

declare(strict_types=1);

namespace Sodeli\Tests;

use PHPUnit\Framework\TestCase;
use Sodeli\Database\ConnectionFactory;
use Sodeli\Database\Migrator;

/**
 * Against a real MySQL: CI's service, or compose.yaml's locally. Skipped without SODELI_TEST_DSN.
 */
final class MigratorTest extends TestCase
{
    private \PDO $pdo;
    private string $directory;

    protected function setUp(): void
    {
        $dsn = getenv('SODELI_TEST_DSN');
        if (!is_string($dsn) || $dsn === '') {
            self::markTestSkipped('SODELI_TEST_DSN is not set (see README.md)');
        }
        $this->pdo = ConnectionFactory::connect(
            $dsn,
            (string) getenv('SODELI_TEST_DB_USER'),
            (string) getenv('SODELI_TEST_DB_PASSWORD'),
        );
        $this->pdo->exec('DROP TABLE IF EXISTS schema_migrations, migrator_test');
        $this->directory = sys_get_temp_dir() . '/sodeli-migrations-' . bin2hex(random_bytes(6));
        mkdir($this->directory);
    }

    protected function tearDown(): void
    {
        if (isset($this->directory)) {
            array_map(unlink(...), glob($this->directory . '/*') ?: []);
            rmdir($this->directory);
            $this->pdo->exec('DROP TABLE IF EXISTS schema_migrations, migrator_test');
        }
    }

    public function testAppliesEachMigrationOnceInOrder(): void
    {
        file_put_contents($this->directory . '/0002_insert.php', '<?php return ["INSERT INTO migrator_test VALUES (1)"];');
        file_put_contents($this->directory . '/0001_create.php', '<?php return ["CREATE TABLE migrator_test (id INT)"];');
        $migrator = new Migrator($this->pdo, $this->directory);

        self::assertSame(['0001_create', '0002_insert'], $migrator->migrate());
        self::assertSame([], $migrator->migrate());
        $count = $this->pdo->query('SELECT COUNT(*) FROM migrator_test');
        self::assertNotFalse($count);
        self::assertSame(1, $count->fetchColumn());
    }
}
