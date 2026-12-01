<?php

declare(strict_types=1);

namespace Sodeli\Database;

/**
 * Applies the migrations in migrations/ that the database hasn't had yet, in the order of their file names, and
 * records each in schema_migrations.
 *
 * A migration is a PHP file, such as 0001_create_pages.php, that returns a list of SQL statements. One statement per
 * entry, so nothing has to split SQL. MySQL commits each DDL statement on its own, so a migration that fails halfway
 * stays half applied: keep each one small, and never edit one that may have run in production.
 */
final readonly class Migrator
{
    public function __construct(
        private \PDO $pdo,
        private string $directory,
    ) {}

    /** @return list<string> the migrations it applied */
    public function migrate(): array
    {
        $this->pdo->exec(
            'CREATE TABLE IF NOT EXISTS schema_migrations ('
            . ' version VARCHAR(191) NOT NULL PRIMARY KEY,'
            . ' applied_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP'
            . ') ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci',
        );
        $versions = $this->pdo->query('SELECT version FROM schema_migrations');
        $done = $versions === false ? [] : $versions->fetchAll(\PDO::FETCH_COLUMN);

        $applied = [];
        foreach ($this->pending($done) as $version => $file) {
            $statements = require $file;
            if (!is_array($statements)) {
                throw new \RuntimeException("{$file} must return a list of SQL statements");
            }
            foreach ($statements as $statement) {
                if (!is_string($statement)) {
                    throw new \RuntimeException("{$file} must return a list of SQL statements");
                }
                $this->pdo->exec($statement);
            }
            $this->pdo->prepare('INSERT INTO schema_migrations (version) VALUES (?)')->execute([$version]);
            $applied[] = $version;
        }

        return $applied;
    }

    /**
     * @param array<mixed> $done
     *
     * @return array<string, string> version => file
     */
    private function pending(array $done): array
    {
        $files = glob($this->directory . '/*.php') ?: [];
        sort($files, SORT_STRING);
        $pending = [];
        foreach ($files as $file) {
            $version = basename($file, '.php');
            if (!in_array($version, $done, true)) {
                $pending[$version] = $file;
            }
        }

        return $pending;
    }
}
