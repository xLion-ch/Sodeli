<?php

declare(strict_types=1);

namespace Sodeli\Account;

/**
 * An admin's one-time links, each of which makes one account within a week.
 */
final readonly class Invitations
{
    public const int VALID_DAYS = 7;

    public function __construct(
        private \PDO $pdo,
        private Users $users,
        private Passwords $passwords,
    ) {}

    /** @return array{id: int, token: string} the new invitation, and its token, which is shown this once */
    public function create(int $createdBy, ?string $note): array
    {
        $token = Tokens::create();
        $this->pdo
            ->prepare('INSERT INTO invitations (token_hash, note, created_by, created_at, expires_at) VALUES (?, ?, ?, UTC_TIMESTAMP(), UTC_TIMESTAMP() + INTERVAL ? DAY)')
            ->execute([Tokens::hash($token), $note, $createdBy, self::VALID_DAYS]);

        return ['id' => (int) $this->pdo->lastInsertId(), 'token' => $token];
    }

    /** @return list<array{id: int, note: string|null, createdAt: string, expiresAt: string}> the open ones, newest first */
    public function listOpen(): array
    {
        $statement = $this->pdo->query('SELECT id, note, created_at, expires_at FROM invitations WHERE used_at IS NULL AND expires_at > UTC_TIMESTAMP() ORDER BY id DESC');
        $invitations = [];
        foreach ($statement === false ? [] : $statement->fetchAll() as $row) {
            assert(is_array($row) && is_numeric($row['id']) && is_string($row['created_at']) && is_string($row['expires_at']));
            $invitations[] = [
                'id' => (int) $row['id'],
                'note' => is_string($row['note']) ? $row['note'] : null,
                'createdAt' => Tokens::isoTime($row['created_at']),
                'expiresAt' => Tokens::isoTime($row['expires_at']),
            ];
        }

        return $invitations;
    }

    /** @return bool whether there was such an invitation, still open */
    public function delete(int $id): bool
    {
        $statement = $this->pdo->prepare('DELETE FROM invitations WHERE id = ? AND used_at IS NULL');
        $statement->execute([$id]);

        return $statement->rowCount() === 1;
    }

    /** @return array{id: int, invitedBy: string}|null the open invitation with that token */
    public function findOpen(#[\SensitiveParameter] string $token): ?array
    {
        if (!Tokens::isWellFormed($token)) {
            return null;
        }
        $statement = $this->pdo->prepare(
            'SELECT i.id, u.name FROM invitations i JOIN users u ON u.id = i.created_by'
            . ' WHERE i.token_hash = ? AND i.used_at IS NULL AND i.expires_at > UTC_TIMESTAMP()',
        );
        $statement->execute([Tokens::hash($token)]);
        $row = $statement->fetch();
        if (!is_array($row) || !is_numeric($row['id']) || !is_string($row['name'])) {
            return null;
        }

        return ['id' => (int) $row['id'], 'invitedBy' => $row['name']];
    }

    /**
     * Makes the invited account and uses the invitation up, both or neither.
     *
     * @return int|null the new user's id, or null when the invitation was used in the meantime
     *
     * @throws EmailTaken
     */
    public function accept(int $id, string $email, string $name, #[\SensitiveParameter] string $password): ?int
    {
        $hash = $this->passwords->hash($password);
        $this->pdo->beginTransaction();
        try {
            $use = $this->pdo->prepare('UPDATE invitations SET used_at = UTC_TIMESTAMP() WHERE id = ? AND used_at IS NULL AND expires_at > UTC_TIMESTAMP()');
            $use->execute([$id]);
            if ($use->rowCount() !== 1) {
                $this->pdo->rollBack();

                return null;
            }
            try {
                $userId = $this->users->create($email, $name, $hash, false);
            } catch (\PDOException $exception) {
                // 23000: the unique key on email.
                throw $exception->getCode() === '23000' ? new EmailTaken() : $exception;
            }
            $this->pdo->prepare('UPDATE invitations SET used_by = ? WHERE id = ?')->execute([$userId, $id]);
            $this->pdo->commit();

            return $userId;
        } catch (\Throwable $exception) {
            if ($this->pdo->inTransaction()) {
                $this->pdo->rollBack();
            }

            throw $exception;
        }
    }
}
