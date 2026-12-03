<?php

declare(strict_types=1);

namespace Sodeli\Account;

/**
 * Counts attempts, by key, in a sliding window, so that guessing a password or a code gets slow. Without cron, old
 * attempts are deleted as new ones come in.
 *
 * An attempt counts before it's checked (attempt()), and stops counting once it succeeds (Attempt::succeeded()): so
 * requests sent at once count each other, and no more of them get through than a limit lets, however many there are.
 * Checking first and counting after a failure would let them all through, each before any other had failed.
 */
final readonly class Throttle
{
    /** How long a failed attempt counts, unless a limit says otherwise. */
    public const int WINDOW_SECONDS = 15 * 60;

    /** The longest window a limit may have: attempts older than this are deleted. */
    public const int LONGEST_SECONDS = 24 * 60 * 60;

    public function __construct(private \PDO $pdo) {}

    /**
     * Counts an attempt against each key of `$limits`, once per key, and answers it, or null when it's one too many
     * for any of them: then it doesn't count.
     *
     * @param list<Limit> $limits
     */
    public function attempt(array $limits): ?Attempt
    {
        $this->purge();
        $insert = $this->pdo->prepare('INSERT INTO throttle (key_hash, attempted_at) VALUES (?, UTC_TIMESTAMP())');
        $ids = [];
        foreach (array_unique(array_map(static fn(Limit $limit): string => $limit->key, $limits)) as $key) {
            $insert->execute([self::hash($key)]);
            $ids[] = (int) $this->pdo->lastInsertId();
        }
        $attempt = new Attempt($this->pdo, $ids);
        foreach ($limits as $limit) {
            if ($this->count($limit->key, $limit->seconds) > $limit->max) {
                $attempt->succeeded();

                return null;
            }
        }

        return $attempt;
    }

    /** Counts a failure against `$key` that no limit of this request checks: another route's. */
    public function fail(string $key): void
    {
        $this->purge();
        $this->pdo
            ->prepare('INSERT INTO throttle (key_hash, attempted_at) VALUES (?, UTC_TIMESTAMP())')
            ->execute([self::hash($key)]);
    }

    /** Forgets $key's failures, once it succeeded. */
    public function clear(string $key): void
    {
        $this->pdo->prepare('DELETE FROM throttle WHERE key_hash = ?')->execute([self::hash($key)]);
    }

    /** How many attempts count against `$key` within the last `$seconds`. */
    public function count(string $key, int $seconds = self::WINDOW_SECONDS): int
    {
        $statement = $this->pdo->prepare(
            'SELECT COUNT(*) FROM throttle WHERE key_hash = ? AND attempted_at > UTC_TIMESTAMP() - INTERVAL ? SECOND',
        );
        $statement->execute([self::hash($key), $seconds]);

        return (int) $statement->fetchColumn();
    }

    private function purge(): void
    {
        $this->pdo
            ->prepare('DELETE FROM throttle WHERE attempted_at < UTC_TIMESTAMP() - INTERVAL ? SECOND')
            ->execute([self::LONGEST_SECONDS]);
    }

    private static function hash(string $key): string
    {
        return hash('sha256', $key);
    }
}
