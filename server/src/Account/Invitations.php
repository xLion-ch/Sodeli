<?php

declare(strict_types=1);

namespace Sodeli\Account;

/**
 * An admin's one-time links, each of which makes one account within a week. One the admin emailed makes an account
 * with that address alone; another, where the server sends emails, with an address confirmed by a code emailed to it
 * (createCode()), so that no one makes an account with someone else's.
 */
final readonly class Invitations
{
    public const int VALID_DAYS = 7;

    /** How long a code that confirms an address lasts, and how many wrong tries it takes. */
    public const int CODE_MINUTES = 60;
    public const int MAX_CODE_FAILURES = 5;

    private const string CODE_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';

    public function __construct(
        private \PDO $pdo,
        private Users $users,
        private Passwords $passwords,
    ) {}

    /**
     * @param string|null $email the address the admin sends it to, which alone may join with it
     *
     * @return array{id: int, token: string} the new invitation, and its token, which is shown this once
     */
    public function create(int $createdBy, ?string $note, ?string $email = null): array
    {
        $token = Tokens::create();
        $this->pdo
            ->prepare('INSERT INTO invitations (token_hash, note, created_by, created_at, expires_at, email) VALUES (?, ?, ?, UTC_TIMESTAMP(), UTC_TIMESTAMP() + INTERVAL ? DAY, ?)')
            ->execute([Tokens::hash($token), $note, $createdBy, self::VALID_DAYS, $email]);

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

    /**
     * @return array{id: int, invitedBy: string, email: string|null}|null the open invitation with that token, and the
     *                                                                     address it was sent to, if any
     */
    public function findOpen(#[\SensitiveParameter] string $token): ?array
    {
        if (!Tokens::isWellFormed($token)) {
            return null;
        }
        $statement = $this->pdo->prepare(
            'SELECT i.id, i.email, u.name FROM invitations i JOIN users u ON u.id = i.created_by'
            . ' WHERE i.token_hash = ? AND i.used_at IS NULL AND i.expires_at > UTC_TIMESTAMP()',
        );
        $statement->execute([Tokens::hash($token)]);
        $row = $statement->fetch();
        if (!is_array($row) || !is_numeric($row['id']) || !is_string($row['name'])) {
            return null;
        }

        return ['id' => (int) $row['id'], 'invitedBy' => $row['name'], 'email' => is_string($row['email']) ? $row['email'] : null];
    }

    /**
     * A new code that confirms `$email` for the invitation, replacing any earlier one: ten letters and digits without
     * look-alikes, "abcde-fghjk", valid for CODE_MINUTES and MAX_CODE_FAILURES wrong tries.
     */
    public function createCode(int $id, string $email): string
    {
        $code = '';
        for ($i = 0; $i < 10; ++$i) {
            $code .= self::CODE_ALPHABET[random_int(0, strlen(self::CODE_ALPHABET) - 1)];
        }
        $this->pdo
            ->prepare('UPDATE invitations SET code_email = ?, code_hash = ?, code_expires_at = UTC_TIMESTAMP() + INTERVAL ? MINUTE, code_failures = 0 WHERE id = ?')
            ->execute([$email, self::hashCode($code), self::CODE_MINUTES, $id]);

        return substr($code, 0, 5) . '-' . substr($code, 5);
    }

    /** Whether `$code` is the invitation's open code for `$email`. A wrong one counts against it. */
    public function checkCode(int $id, string $email, #[\SensitiveParameter] string $code): bool
    {
        $statement = $this->pdo->prepare(
            'SELECT code_hash FROM invitations WHERE id = ? AND code_email = ? AND code_expires_at > UTC_TIMESTAMP() AND code_failures < ?',
        );
        $statement->execute([$id, $email, self::MAX_CODE_FAILURES]);
        $hash = $statement->fetchColumn();
        if (!is_string($hash)) {
            return false;
        }
        if (!hash_equals($hash, self::hashCode($code))) {
            $this->pdo->prepare('UPDATE invitations SET code_failures = code_failures + 1 WHERE id = ?')->execute([$id]);

            return false;
        }

        return true;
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

    /** Ignores case, spaces and dashes, which people type as they like. */
    private static function hashCode(string $code): string
    {
        return hash('sha256', preg_replace('/[\s-]+/', '', strtolower($code)) ?? '');
    }
}
