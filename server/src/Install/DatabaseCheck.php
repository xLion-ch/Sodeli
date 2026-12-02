<?php

declare(strict_types=1);

namespace Sodeli\Install;

use Sodeli\Database\ConnectionFactory;
use Sodeli\DatabaseConfig;

/**
 * Whether the installer may use a database: it connects, it's MySQL 8.0 or MariaDB 10.6 or later, and it's either
 * empty or Sodeli's already (it has schema_migrations), which the installation then keeps. A database with other
 * tables is refused: Sodeli's tables have no prefix.
 */
final class DatabaseCheck
{
    /**
     * @return array{state: 'empty'|'sodeli', version: string}
     *
     * @throws InstallError "database-unreachable", "database-version", "database-not-empty"
     */
    public static function check(DatabaseConfig $db): array
    {
        try {
            $pdo = ConnectionFactory::create($db);
        } catch (\PDOException $exception) {
            throw new InstallError('database-unreachable', $exception->getMessage());
        }
        $statement = $pdo->query('SELECT VERSION()');
        $version = $statement === false ? '' : (string) $statement->fetchColumn();
        $mariaDb = stripos($version, 'mariadb') !== false;
        if (version_compare((string) preg_replace('/[^0-9.].*$/', '', $version), $mariaDb ? '10.6' : '8.0', '<')) {
            throw new InstallError('database-version', $version);
        }
        $statement = $pdo->query('SHOW TABLES');
        $tables = $statement === false ? [] : $statement->fetchAll(\PDO::FETCH_COLUMN);
        if ($tables === []) {
            return ['state' => 'empty', 'version' => $version];
        }
        if (in_array('schema_migrations', $tables, true)) {
            return ['state' => 'sodeli', 'version' => $version];
        }

        throw new InstallError('database-not-empty', implode(', ', array_slice(array_map(static fn(mixed $table): string => is_string($table) ? $table : '', $tables), 0, 5)));
    }
}
