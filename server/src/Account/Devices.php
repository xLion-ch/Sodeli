<?php

declare(strict_types=1);

namespace Sodeli\Account;

/**
 * A device is one login: a browser or a desktop app. It holds a bearer token, of which the server keeps only the
 * SHA-256, and lasts until it's logged out or revoked, or until it hasn't reached the server for EXPIRES_DAYS: a
 * forgotten device, whose token then works no more. The device keeps what it has, changes not pushed yet among them,
 * and pushes them once its user logs in again. These are the app's devices, of kind "app"; calendar passwords are rows
 * of kind "caldav" (CalendarPasswords), which nothing here finds, lists or deletes.
 */
final readonly class Devices
{
    public const int EXPIRES_DAYS = 90;

    public function __construct(private \PDO $pdo) {}

    /** @return array{id: int, token: string} the new device, and its token, which is shown this once */
    public function create(int $userId, string $name): array
    {
        $this->deleteExpired();
        $token = Tokens::create();
        $this->pdo
            ->prepare("INSERT INTO devices (user_id, kind, name, token_hash, created_at, last_seen_at) VALUES (?, 'app', ?, ?, UTC_TIMESTAMP(), UTC_TIMESTAMP())")
            ->execute([$userId, $name, Tokens::hash($token)]);

        return ['id' => (int) $this->pdo->lastInsertId(), 'token' => $token];
    }

    /** @return array{deviceId: int, userId: int}|null */
    public function findByToken(#[\SensitiveParameter] string $token): ?array
    {
        if ($token === '' || strlen($token) > 100) {
            return null;
        }
        $statement = $this->pdo->prepare(
            "SELECT id, user_id FROM devices WHERE token_hash = ? AND kind = 'app' AND last_seen_at > UTC_TIMESTAMP() - INTERVAL ? DAY",
        );
        $statement->execute([Tokens::hash($token), self::EXPIRES_DAYS]);
        $row = $statement->fetch();
        if (!is_array($row)) {
            return null;
        }

        return ['deviceId' => (int) (is_numeric($row['id']) ? $row['id'] : 0), 'userId' => (int) (is_numeric($row['user_id']) ? $row['user_id'] : 0)];
    }

    /** Records that the device was seen, at most once a minute, to spare the database a write per request. */
    public function touch(int $deviceId): void
    {
        $this->pdo
            ->prepare('UPDATE devices SET last_seen_at = UTC_TIMESTAMP() WHERE id = ? AND last_seen_at < UTC_TIMESTAMP() - INTERVAL 1 MINUTE')
            ->execute([$deviceId]);
    }

    /** @return list<array{id: int, name: string, createdAt: string, lastSeenAt: string}> newest first */
    public function listForUser(int $userId): array
    {
        $this->deleteExpired();
        $statement = $this->pdo->prepare("SELECT id, name, created_at, last_seen_at FROM devices WHERE user_id = ? AND kind = 'app' ORDER BY last_seen_at DESC, id DESC");
        $statement->execute([$userId]);
        $devices = [];
        foreach ($statement->fetchAll() as $row) {
            assert(is_array($row) && is_numeric($row['id']) && is_string($row['name']) && is_string($row['created_at']) && is_string($row['last_seen_at']));
            $devices[] = [
                'id' => (int) $row['id'],
                'name' => $row['name'],
                'createdAt' => Tokens::isoTime($row['created_at']),
                'lastSeenAt' => Tokens::isoTime($row['last_seen_at']),
            ];
        }

        return $devices;
    }

    /** @return bool whether the user had that device */
    public function deleteForUser(int $userId, int $deviceId): bool
    {
        $statement = $this->pdo->prepare("DELETE FROM devices WHERE id = ? AND user_id = ? AND kind = 'app'");
        $statement->execute([$deviceId, $userId]);

        return $statement->rowCount() === 1;
    }

    /**
     * Logs out the user's devices, all of them or all but one, and ends the logins under way with their password:
     * their tickets for a second step. Calendar passwords stay.
     */
    public function logOut(int $userId, ?int $except = null): void
    {
        $this->pdo
            ->prepare("DELETE FROM devices WHERE user_id = ? AND kind = 'app' AND id <> ?")
            ->execute([$userId, $except ?? 0]);
        $this->pdo->prepare('DELETE FROM login_tickets WHERE user_id = ?')->execute([$userId]);
    }

    /** Deletes the app's devices that haven't reached the server for EXPIRES_DAYS, with their push subscriptions. */
    public function deleteExpired(): void
    {
        $this->pdo
            ->prepare("DELETE FROM devices WHERE kind = 'app' AND last_seen_at < UTC_TIMESTAMP() - INTERVAL ? DAY")
            ->execute([self::EXPIRES_DAYS]);
    }

    public function delete(int $deviceId): void
    {
        $this->pdo->prepare('DELETE FROM devices WHERE id = ?')->execute([$deviceId]);
    }
}
