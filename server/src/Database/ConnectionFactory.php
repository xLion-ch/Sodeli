<?php

declare(strict_types=1);

namespace Sodeli\Database;

use Sodeli\DatabaseConfig;

final class ConnectionFactory
{
    public static function create(DatabaseConfig $db): \PDO
    {
        return self::connect($db->dsn(), $db->user, $db->password);
    }

    public static function connect(string $dsn, string $user, #[\SensitiveParameter] string $password): \PDO
    {
        $pdo = new \PDO($dsn, $user, $password, [
            \PDO::ATTR_ERRMODE => \PDO::ERRMODE_EXCEPTION,
            \PDO::ATTR_DEFAULT_FETCH_MODE => \PDO::FETCH_ASSOC,
            \PDO::ATTR_EMULATE_PREPARES => false,
        ]);
        $pdo->exec("SET NAMES utf8mb4 COLLATE utf8mb4_unicode_ci, time_zone = '+00:00'");

        return $pdo;
    }
}
