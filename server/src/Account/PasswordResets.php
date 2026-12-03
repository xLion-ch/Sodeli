<?php

declare(strict_types=1);

namespace Sodeli\Account;

/**
 * Resets of a forgotten password, two ways, each of which sets a new one once:
 *
 * - A link the admin makes for an account and hands over: a token, valid for LINK_HOURS. A newer link replaces it.
 * - A code emailed to the account's address, which its owner types where they asked: ten letters and digits without
 *   look-alikes, "abcde-fghjk", valid for CODE_MINUTES and MAX_CODE_FAILURES wrong tries. A newer code replaces it.
 *   An email carries a code rather than a link, since a link would name the server by the request's Host, which
 *   whoever asks chooses.
 *
 * Only a secret's SHA-256 is kept. A reset sets the password, and logs out every device of the account (Devices).
 */
final readonly class PasswordResets
{
    public const int LINK_HOURS = 24;
    public const int CODE_MINUTES = 60;
    public const int MAX_CODE_FAILURES = 5;

    private const string CODE_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';

    public function __construct(
        private \PDO $pdo,
        private Users $users,
        private Passwords $passwords,
        private Devices $devices,
    ) {}

    /** @return array{token: string, expiresAt: string} a new link's token, which replaces the account's last one */
    public function createLink(int $userId, int $adminId): array
    {
        $token = Tokens::create();
        $this->replace($userId, 'link', Tokens::hash($token), $adminId, self::LINK_HOURS * 3600);
        $statement = $this->pdo->prepare('SELECT MAX(expires_at) FROM password_resets WHERE user_id = ? AND kind = ?');
        $statement->execute([$userId, 'link']);

        return ['token' => $token, 'expiresAt' => Tokens::isoTime((string) $statement->fetchColumn())];
    }

    /** @return array{id: int, userId: int}|null the open link with that token */
    public function findLink(#[\SensitiveParameter] string $token): ?array
    {
        if (!Tokens::isWellFormed($token)) {
            return null;
        }
        $statement = $this->pdo->prepare(
            "SELECT id, user_id FROM password_resets WHERE secret_hash = ? AND kind = 'link' AND expires_at > UTC_TIMESTAMP()",
        );
        $statement->execute([Tokens::hash($token)]);
        $row = $statement->fetch();
        if (!is_array($row) || !is_numeric($row['id']) || !is_numeric($row['user_id'])) {
            return null;
        }

        return ['id' => (int) $row['id'], 'userId' => (int) $row['user_id']];
    }

    /** @return string a new code for the account, which replaces its last one */
    public function createCode(int $userId): string
    {
        $code = '';
        for ($i = 0; $i < 10; ++$i) {
            $code .= self::CODE_ALPHABET[random_int(0, strlen(self::CODE_ALPHABET) - 1)];
        }
        $this->replace($userId, 'email', self::hashCode($code), null, self::CODE_MINUTES * 60);

        return substr($code, 0, 5) . '-' . substr($code, 5);
    }

    /**
     * Whether $code is the account's open code. A wrong one counts against it; after MAX_CODE_FAILURES it's gone.
     *
     * @return int|null the reset's id
     */
    public function checkCode(int $userId, #[\SensitiveParameter] string $code): ?int
    {
        $statement = $this->pdo->prepare(
            "SELECT id, secret_hash FROM password_resets WHERE user_id = ? AND kind = 'email' AND expires_at > UTC_TIMESTAMP() AND failures < ?",
        );
        $statement->execute([$userId, self::MAX_CODE_FAILURES]);
        $row = $statement->fetch();
        if (!is_array($row) || !is_numeric($row['id']) || !is_string($row['secret_hash'])) {
            return null;
        }
        if (!hash_equals($row['secret_hash'], self::hashCode($code))) {
            $this->pdo->prepare('UPDATE password_resets SET failures = failures + 1 WHERE id = ?')->execute([(int) $row['id']]);

            return null;
        }

        return (int) $row['id'];
    }

    /**
     * Sets the account's new password with a reset, which then works no more, nor do the account's other resets, and
     * logs out all of its devices.
     *
     * @return bool false when another request used the reset first
     */
    public function complete(int $resetId, int $userId, #[\SensitiveParameter] string $password): bool
    {
        $use = $this->pdo->prepare('DELETE FROM password_resets WHERE id = ? AND user_id = ?');
        $use->execute([$resetId, $userId]);
        if ($use->rowCount() !== 1) {
            return false;
        }
        $this->pdo->prepare('DELETE FROM password_resets WHERE user_id = ?')->execute([$userId]);
        $this->users->updatePasswordHash($userId, $this->passwords->hash($password));
        $this->devices->logOut($userId);

        return true;
    }

    private function replace(int $userId, string $kind, string $secretHash, ?int $createdBy, int $seconds): void
    {
        $this->pdo->exec('DELETE FROM password_resets WHERE expires_at < UTC_TIMESTAMP()');
        $this->pdo->prepare('DELETE FROM password_resets WHERE user_id = ? AND kind = ?')->execute([$userId, $kind]);
        $this->pdo
            ->prepare('INSERT INTO password_resets (user_id, kind, secret_hash, created_by, created_at, expires_at) VALUES (?, ?, ?, ?, UTC_TIMESTAMP(), UTC_TIMESTAMP() + INTERVAL ? SECOND)')
            ->execute([$userId, $kind, $secretHash, $createdBy, $seconds]);
    }

    /** Ignores case, spaces and dashes, which people type as they like. */
    private static function hashCode(string $code): string
    {
        return hash('sha256', preg_replace('/[\s-]+/', '', strtolower($code)) ?? '');
    }
}
