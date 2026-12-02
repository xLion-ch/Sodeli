<?php

declare(strict_types=1);

namespace Sodeli\Account;

/**
 * Calendar passwords: what calendar apps log in with, by Basic Auth with the account's email address (CalDav\
 * BasicAuth). Each is a row of `devices` of kind "caldav", named by the account, shown once as it's made and revocable,
 * which the API refuses (Devices finds only the app's). Changes made through one are its device's.
 *
 * A password is 20 random lowercase letters in groups of four, "abcd-efgh-ijkl-mnop-qrst" (94 bits), to be typed on a
 * phone if need be; the hyphens and case don't count. The server keeps only its SHA-256, as for tokens.
 */
final readonly class CalendarPasswords
{
    public const string KIND = 'caldav';

    private const string LETTERS = 'abcdefghijklmnopqrstuvwxyz';

    public function __construct(private \PDO $pdo) {}

    /** @return array{id: int, password: string} the new password, which is shown this once */
    public function create(int $userId, string $name): array
    {
        $letters = '';
        for ($i = 0; $i < 20; $i++) {
            $letters .= self::LETTERS[random_int(0, 25)];
        }
        $password = implode('-', str_split($letters, 4));
        $this->pdo
            ->prepare('INSERT INTO devices (user_id, kind, name, token_hash, created_at, last_seen_at) VALUES (?, ?, ?, ?, UTC_TIMESTAMP(), UTC_TIMESTAMP())')
            ->execute([$userId, self::KIND, $name, self::hash($password)]);

        return ['id' => (int) $this->pdo->lastInsertId(), 'password' => $password];
    }

    /** @return list<array{id: int, name: string, createdAt: string, lastSeenAt: string}> newest first */
    public function listForUser(int $userId): array
    {
        $statement = $this->pdo->prepare('SELECT id, name, created_at, last_seen_at FROM devices WHERE user_id = ? AND kind = ? ORDER BY id DESC');
        $statement->execute([$userId, self::KIND]);
        $passwords = [];
        foreach ($statement->fetchAll() as $row) {
            assert(is_array($row) && is_numeric($row['id']) && is_string($row['name']) && is_string($row['created_at']) && is_string($row['last_seen_at']));
            $passwords[] = [
                'id' => (int) $row['id'],
                'name' => $row['name'],
                'createdAt' => Tokens::isoTime($row['created_at']),
                'lastSeenAt' => Tokens::isoTime($row['last_seen_at']),
            ];
        }

        return $passwords;
    }

    /** @return bool whether the user had that password */
    public function deleteForUser(int $userId, int $id): bool
    {
        $statement = $this->pdo->prepare('DELETE FROM devices WHERE id = ? AND user_id = ? AND kind = ?');
        $statement->execute([$id, $userId, self::KIND]);

        return $statement->rowCount() === 1;
    }

    /**
     * The account and the password's device, for an email address and a calendar password; null when they don't go
     * together. Marks the device as seen, at most once a minute.
     *
     * @return array{userId: int, deviceId: int}|null
     */
    public function verify(string $email, #[\SensitiveParameter] string $password): ?array
    {
        if ($password === '' || strlen($password) > 100) {
            return null;
        }
        $statement = $this->pdo->prepare(
            'SELECT d.id, d.user_id FROM devices d JOIN users u ON u.id = d.user_id WHERE d.token_hash = ? AND d.kind = ? AND u.email = ?',
        );
        $statement->execute([self::hash($password), self::KIND, mb_strtolower(trim($email))]);
        $row = $statement->fetch();
        if (!is_array($row) || !is_numeric($row['id']) || !is_numeric($row['user_id'])) {
            return null;
        }
        $this->pdo
            ->prepare('UPDATE devices SET last_seen_at = UTC_TIMESTAMP() WHERE id = ? AND last_seen_at < UTC_TIMESTAMP() - INTERVAL 1 MINUTE')
            ->execute([$row['id']]);

        return ['userId' => (int) $row['user_id'], 'deviceId' => (int) $row['id']];
    }

    /** Hyphens, spaces and case don't count: "ABCD efgh-…" is "abcd-efgh-…". */
    private static function hash(#[\SensitiveParameter] string $password): string
    {
        return Tokens::hash((string) preg_replace('/[^a-z]/', '', strtolower($password)));
    }
}
