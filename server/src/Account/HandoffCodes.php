<?php

declare(strict_types=1);

namespace Sodeli\Account;

/**
 * Carries a login from the browser to the desktop app, whose page can't use the server's passkeys. The app makes a
 * secret verifier and sends only its SHA-256, the challenge, to the browser. A passkey login there answers a code
 * bound to that challenge, which the browser hands to the app through a sodeli:// link, and which only the app, with
 * the verifier, can swap for a device token. Codes last two minutes and work once.
 */
final readonly class HandoffCodes
{
    public const int VALID_SECONDS = 120;

    public function __construct(private \PDO $pdo) {}

    public static function isChallenge(string $challenge): bool
    {
        return Tokens::isWellFormed($challenge);
    }

    public function create(int $userId, string $challenge): string
    {
        $this->pdo->exec('DELETE FROM handoff_codes WHERE expires_at < UTC_TIMESTAMP()');
        $code = Tokens::create();
        $this->pdo
            ->prepare('INSERT INTO handoff_codes (code_hash, challenge, user_id, expires_at) VALUES (?, ?, ?, UTC_TIMESTAMP() + INTERVAL ? SECOND)')
            ->execute([Tokens::hash($code), $challenge, $userId, self::VALID_SECONDS]);

        return $code;
    }

    /** @return int|null the user, once: the code is gone afterwards, whether the verifier was right or not */
    public function redeem(#[\SensitiveParameter] string $code, #[\SensitiveParameter] string $verifier): ?int
    {
        if (!Tokens::isWellFormed($code)) {
            return null;
        }
        $statement = $this->pdo->prepare('SELECT id, challenge, user_id FROM handoff_codes WHERE code_hash = ? AND expires_at > UTC_TIMESTAMP()');
        $statement->execute([Tokens::hash($code)]);
        $row = $statement->fetch();
        if (!is_array($row) || !is_numeric($row['id']) || !is_string($row['challenge']) || !is_numeric($row['user_id'])) {
            return null;
        }
        $delete = $this->pdo->prepare('DELETE FROM handoff_codes WHERE id = ?');
        $delete->execute([(int) $row['id']]);
        $expected = rtrim(strtr(base64_encode(hash('sha256', $verifier, true)), '+/', '-_'), '=');
        if ($delete->rowCount() !== 1 || !hash_equals($row['challenge'], $expected)) {
            return null;
        }

        return (int) $row['user_id'];
    }
}
