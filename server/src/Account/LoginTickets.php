<?php

declare(strict_types=1);

namespace Sodeli\Account;

/**
 * What a login holds between its password and its second factor: a token, valid for five minutes and five wrong
 * codes, that names the user whose password was right.
 */
final readonly class LoginTickets
{
    public const int VALID_SECONDS = 300;
    public const int MAX_FAILURES = 5;

    public function __construct(private \PDO $pdo) {}

    public function create(int $userId): string
    {
        $this->pdo->exec('DELETE FROM login_tickets WHERE expires_at < UTC_TIMESTAMP()');
        $token = Tokens::create();
        $this->pdo
            ->prepare('INSERT INTO login_tickets (token_hash, user_id, expires_at) VALUES (?, ?, UTC_TIMESTAMP() + INTERVAL ? SECOND)')
            ->execute([Tokens::hash($token), $userId, self::VALID_SECONDS]);

        return $token;
    }

    /** @return array{id: int, userId: int}|null */
    public function find(#[\SensitiveParameter] string $token): ?array
    {
        if (!Tokens::isWellFormed($token)) {
            return null;
        }
        $statement = $this->pdo->prepare('SELECT id, user_id FROM login_tickets WHERE token_hash = ? AND expires_at > UTC_TIMESTAMP() AND failures < ?');
        $statement->execute([Tokens::hash($token), self::MAX_FAILURES]);
        $row = $statement->fetch();
        if (!is_array($row) || !is_numeric($row['id']) || !is_numeric($row['user_id'])) {
            return null;
        }

        return ['id' => (int) $row['id'], 'userId' => (int) $row['user_id']];
    }

    public function fail(int $id): void
    {
        $this->pdo->prepare('UPDATE login_tickets SET failures = failures + 1 WHERE id = ?')->execute([$id]);
    }

    public function delete(int $id): void
    {
        $this->pdo->prepare('DELETE FROM login_tickets WHERE id = ?')->execute([$id]);
    }
}
