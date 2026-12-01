<?php

declare(strict_types=1);

namespace Sodeli\Account;

/**
 * Counts failed attempts, by key, in a sliding window, so that guessing a password or a code gets slow. Without cron,
 * old attempts are deleted as new ones come in.
 */
final readonly class Throttle
{
    /** How long a failed attempt counts. */
    public const int WINDOW_SECONDS = 15 * 60;

    public function __construct(private \PDO $pdo) {}

    /** Whether $key has failed $max times or more within the window. */
    public function isBlocked(string $key, int $max): bool
    {
        $statement = $this->pdo->prepare(
            'SELECT COUNT(*) FROM throttle WHERE key_hash = ? AND attempted_at > UTC_TIMESTAMP() - INTERVAL ? SECOND',
        );
        $statement->execute([self::hash($key), self::WINDOW_SECONDS]);

        return (int) $statement->fetchColumn() >= $max;
    }

    public function fail(string $key): void
    {
        $this->pdo
            ->prepare('INSERT INTO throttle (key_hash, attempted_at) VALUES (?, UTC_TIMESTAMP())')
            ->execute([self::hash($key)]);
        $this->pdo
            ->prepare('DELETE FROM throttle WHERE attempted_at < UTC_TIMESTAMP() - INTERVAL ? SECOND')
            ->execute([self::WINDOW_SECONDS]);
    }

    /** Forgets $key's failures, once it succeeded. */
    public function clear(string $key): void
    {
        $this->pdo->prepare('DELETE FROM throttle WHERE key_hash = ?')->execute([self::hash($key)]);
    }

    private static function hash(string $key): string
    {
        return hash('sha256', $key);
    }
}
