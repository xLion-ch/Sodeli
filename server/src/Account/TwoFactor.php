<?php

declare(strict_types=1);

namespace Sodeli\Account;

/**
 * A user's optional second factor: an OTP from an authenticator app (Totp), or one of ten one-time recovery codes for
 * when the app is lost. Turned on in two steps: begin() makes a pending secret, which enable() confirms with a code
 * from the app, so nobody gets locked out by a secret their app never read.
 */
final readonly class TwoFactor
{
    public const int RECOVERY_CODES = 10;

    private const string RECOVERY_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';

    public function __construct(private \PDO $pdo) {}

    public function isEnabled(int $userId): bool
    {
        $statement = $this->pdo->prepare('SELECT totp_enabled_at IS NOT NULL FROM users WHERE id = ?');
        $statement->execute([$userId]);

        return (bool) $statement->fetchColumn();
    }

    /** @return string a new pending secret, replacing any earlier one */
    public function begin(int $userId): string
    {
        $secret = Totp::createSecret();
        $this->pdo
            ->prepare('UPDATE users SET totp_secret = ?, totp_last_step = NULL WHERE id = ? AND totp_enabled_at IS NULL')
            ->execute([$secret, $userId]);

        return $secret;
    }

    /** @return list<string>|null the recovery codes, or null when the code isn't the pending secret's */
    public function enable(int $userId, string $code): ?array
    {
        $statement = $this->pdo->prepare('SELECT totp_secret FROM users WHERE id = ? AND totp_enabled_at IS NULL');
        $statement->execute([$userId]);
        $secret = $statement->fetchColumn();
        $step = is_string($secret) ? Totp::verify($secret, $code, time()) : null;
        if ($step === null) {
            return null;
        }
        $this->pdo
            ->prepare('UPDATE users SET totp_enabled_at = UTC_TIMESTAMP(), totp_last_step = ? WHERE id = ?')
            ->execute([$step, $userId]);

        return $this->createRecoveryCodes($userId);
    }

    public function disable(int $userId): void
    {
        $this->pdo
            ->prepare('UPDATE users SET totp_secret = NULL, totp_enabled_at = NULL, totp_last_step = NULL WHERE id = ?')
            ->execute([$userId]);
        $this->pdo->prepare('DELETE FROM recovery_codes WHERE user_id = ?')->execute([$userId]);
    }

    /** Whether $code is the user's current OTP or an unused recovery code, either of which then works no more. */
    public function verify(int $userId, string $code): bool
    {
        $statement = $this->pdo->prepare('SELECT totp_secret, totp_last_step FROM users WHERE id = ? AND totp_enabled_at IS NOT NULL');
        $statement->execute([$userId]);
        $row = $statement->fetch();
        if (!is_array($row) || !is_string($row['totp_secret'])) {
            return false;
        }
        $lastStep = is_numeric($row['totp_last_step']) ? (int) $row['totp_last_step'] : null;
        $step = Totp::verify($row['totp_secret'], $code, time(), $lastStep);
        if ($step !== null) {
            // Only one request can move the step on, so a code can't be used twice at once either.
            $use = $this->pdo->prepare('UPDATE users SET totp_last_step = ? WHERE id = ? AND (totp_last_step IS NULL OR totp_last_step < ?)');
            $use->execute([$step, $userId, $step]);

            return $use->rowCount() === 1;
        }

        $use = $this->pdo->prepare('UPDATE recovery_codes SET used_at = UTC_TIMESTAMP() WHERE user_id = ? AND code_hash = ? AND used_at IS NULL LIMIT 1');
        $use->execute([$userId, self::hashRecoveryCode($code)]);

        return $use->rowCount() === 1;
    }

    /** @return list<string> ten new recovery codes, which replace the old ones */
    public function createRecoveryCodes(int $userId): array
    {
        $this->pdo->prepare('DELETE FROM recovery_codes WHERE user_id = ?')->execute([$userId]);
        $insert = $this->pdo->prepare('INSERT INTO recovery_codes (user_id, code_hash) VALUES (?, ?)');
        $codes = [];
        for ($i = 0; $i < self::RECOVERY_CODES; ++$i) {
            $code = '';
            for ($j = 0; $j < 10; ++$j) {
                $code .= self::RECOVERY_ALPHABET[random_int(0, strlen(self::RECOVERY_ALPHABET) - 1)];
            }
            $code = substr($code, 0, 5) . '-' . substr($code, 5);
            $insert->execute([$userId, self::hashRecoveryCode($code)]);
            $codes[] = $code;
        }

        return $codes;
    }

    public function recoveryCodesLeft(int $userId): int
    {
        $statement = $this->pdo->prepare('SELECT COUNT(*) FROM recovery_codes WHERE user_id = ? AND used_at IS NULL');
        $statement->execute([$userId]);

        return (int) $statement->fetchColumn();
    }

    /** Ignores case, spaces and dashes, which people type as they like. */
    private static function hashRecoveryCode(string $code): string
    {
        return hash('sha256', preg_replace('/[\s-]+/', '', strtolower($code)) ?? '');
    }
}
