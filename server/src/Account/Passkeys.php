<?php

declare(strict_types=1);

namespace Sodeli\Account;

use lbuchs\WebAuthn\WebAuthn;
use lbuchs\WebAuthn\WebAuthnException;

/**
 * Passkeys (WebAuthn), by lbuchs/webauthn. A passkey belongs to the server's domain, its relying party ID, which is
 * the host the request came to. Each ceremony starts with options, whose challenge the server keeps for five minutes
 * under a token, and ends with the browser's credential, checked against that challenge once.
 *
 * Passkeys must verify the user (a fingerprint, a face, a PIN), since one logs in on its own. No attestation is asked
 * for: there are no root certificates to check it against, and a passkey's maker doesn't matter here.
 */
final readonly class Passkeys
{
    public const int CHALLENGE_SECONDS = 300;

    public function __construct(private \PDO $pdo) {}

    /** @return array{challenge: string, options: array<mixed>} what navigator.credentials.create() needs, as JSON */
    public function creationOptions(User $user, string $rpId): array
    {
        $webAuthn = self::webAuthn($rpId);
        $args = $webAuthn->getCreateArgs(
            self::fromBase64Url($this->handle($user->id)),
            $user->email,
            $user->name,
            timeout: self::CHALLENGE_SECONDS,
            requireResidentKey: 'required',
            requireUserVerification: 'required',
            excludeCredentialIds: array_map(self::fromBase64Url(...), $this->credentialIds($user->id)),
        );
        $publicKey = $args->publicKey;
        assert($publicKey instanceof \stdClass);
        $publicKey->attestation = 'none';
        unset($publicKey->extensions);

        return $this->withChallenge($webAuthn, $args, 'create', $user->id);
    }

    /**
     * Checks a new passkey and keeps it.
     *
     * @param array{id: string, clientDataJSON: string, attestationObject: string} $credential base64url, as the
     *                                                                                          browser's toJSON()
     *
     * @throws PasskeyFailed
     */
    public function register(int $userId, string $token, string $rpId, array $credential, string $name): int
    {
        $challenge = $this->consumeChallenge($token, 'create');
        if ($challenge === null || $challenge['userId'] !== $userId) {
            throw new PasskeyFailed('challenge');
        }
        try {
            $data = self::webAuthn($rpId)->processCreate(
                self::fromBase64Url($credential['clientDataJSON']),
                self::fromBase64Url($credential['attestationObject']),
                self::fromBase64Url($challenge['challenge']),
                requireUserVerification: true,
            );
        } catch (WebAuthnException $exception) {
            throw new PasskeyFailed($exception->getMessage(), 0, $exception);
        }
        $credentialId = $data->credentialId;
        $publicKey = $data->credentialPublicKey;
        if (!is_string($credentialId) || !is_string($publicKey)) {
            throw new PasskeyFailed('credential');
        }
        try {
            $this->pdo
                ->prepare('INSERT INTO passkeys (user_id, credential_id, public_key, sign_count, name, created_at) VALUES (?, ?, ?, ?, ?, UTC_TIMESTAMP())')
                ->execute([$userId, self::toBase64Url($credentialId), $publicKey, is_int($data->signatureCounter) ? $data->signatureCounter : null, $name]);
        } catch (\PDOException $exception) {
            throw $exception->getCode() === '23000' ? new PasskeyFailed('known passkey', 0, $exception) : $exception;
        }

        return (int) $this->pdo->lastInsertId();
    }

    /**
     * What navigator.credentials.get() needs, as JSON: for any of the server's passkeys, or only $userId's when the
     * passkey is a login's second step.
     *
     * @return array{challenge: string, options: array<mixed>}
     */
    public function requestOptions(string $rpId, ?int $userId = null): array
    {
        $webAuthn = self::webAuthn($rpId);
        $ids = $userId === null ? [] : array_map(self::fromBase64Url(...), $this->credentialIds($userId));
        $args = $webAuthn->getGetArgs($ids, timeout: self::CHALLENGE_SECONDS, requireUserVerification: 'required');

        return $this->withChallenge($webAuthn, $args, 'get', $userId);
    }

    /**
     * Checks a passkey's signature on a challenge.
     *
     * @param array{id: string, clientDataJSON: string, authenticatorData: string, signature: string, userHandle: string|null} $credential
     *                                                                                                                                       base64url, as the browser's toJSON()
     *
     * @return int the passkey's user
     *
     * @throws PasskeyFailed
     */
    public function authenticate(string $token, string $rpId, array $credential): int
    {
        $challenge = $this->consumeChallenge($token, 'get');
        if ($challenge === null) {
            throw new PasskeyFailed('challenge');
        }
        $statement = $this->pdo->prepare(
            'SELECT p.id, p.user_id, p.public_key, p.sign_count, u.passkey_handle FROM passkeys p JOIN users u ON u.id = p.user_id WHERE p.credential_id = ?',
        );
        $statement->execute([$credential['id']]);
        $row = $statement->fetch();
        if (!is_array($row) || !is_numeric($row['id']) || !is_numeric($row['user_id']) || !is_string($row['public_key'])) {
            throw new PasskeyFailed('unknown passkey');
        }
        $userId = (int) $row['user_id'];
        if ($challenge['userId'] !== null && $challenge['userId'] !== $userId) {
            throw new PasskeyFailed('another user');
        }
        if ($credential['userHandle'] !== null && $credential['userHandle'] !== $row['passkey_handle']) {
            throw new PasskeyFailed('user handle');
        }
        $webAuthn = self::webAuthn($rpId);
        try {
            $webAuthn->processGet(
                self::fromBase64Url($credential['clientDataJSON']),
                self::fromBase64Url($credential['authenticatorData']),
                self::fromBase64Url($credential['signature']),
                $row['public_key'],
                self::fromBase64Url($challenge['challenge']),
                is_numeric($row['sign_count']) ? (int) $row['sign_count'] : null,
                requireUserVerification: true,
            );
        } catch (WebAuthnException $exception) {
            throw new PasskeyFailed($exception->getMessage(), 0, $exception);
        }
        $this->pdo
            ->prepare('UPDATE passkeys SET sign_count = ?, last_used_at = UTC_TIMESTAMP() WHERE id = ?')
            ->execute([$webAuthn->getSignatureCounter(), (int) $row['id']]);

        return $userId;
    }

    /** @return list<array{id: int, name: string, createdAt: string, lastUsedAt: string|null}> newest first */
    public function listForUser(int $userId): array
    {
        $statement = $this->pdo->prepare('SELECT id, name, created_at, last_used_at FROM passkeys WHERE user_id = ? ORDER BY id DESC');
        $statement->execute([$userId]);
        $passkeys = [];
        foreach ($statement->fetchAll() as $row) {
            assert(is_array($row) && is_numeric($row['id']) && is_string($row['name']) && is_string($row['created_at']));
            $passkeys[] = [
                'id' => (int) $row['id'],
                'name' => $row['name'],
                'createdAt' => Tokens::isoTime($row['created_at']),
                'lastUsedAt' => is_string($row['last_used_at']) ? Tokens::isoTime($row['last_used_at']) : null,
            ];
        }

        return $passkeys;
    }

    /** @return bool whether the user had that passkey */
    public function deleteForUser(int $userId, int $id): bool
    {
        $statement = $this->pdo->prepare('DELETE FROM passkeys WHERE id = ? AND user_id = ?');
        $statement->execute([$id, $userId]);

        return $statement->rowCount() === 1;
    }

    /** @return list<string> base64url */
    private function credentialIds(int $userId): array
    {
        $statement = $this->pdo->prepare('SELECT credential_id FROM passkeys WHERE user_id = ?');
        $statement->execute([$userId]);

        return array_values(array_filter($statement->fetchAll(\PDO::FETCH_COLUMN), is_string(...)));
    }

    /** The user's random handle, which their passkeys keep: made with their first passkey. */
    private function handle(int $userId): string
    {
        $this->pdo
            ->prepare('UPDATE users SET passkey_handle = ? WHERE id = ? AND passkey_handle IS NULL')
            ->execute([self::toBase64Url(random_bytes(16)), $userId]);
        $statement = $this->pdo->prepare('SELECT passkey_handle FROM users WHERE id = ?');
        $statement->execute([$userId]);
        $handle = $statement->fetchColumn();

        return is_string($handle) ? $handle : throw new \RuntimeException('No such user');
    }

    /** @return array{challenge: string, options: array<mixed>} */
    private function withChallenge(WebAuthn $webAuthn, \stdClass $args, string $purpose, ?int $userId): array
    {
        $this->pdo->exec('DELETE FROM passkey_challenges WHERE expires_at < UTC_TIMESTAMP()');
        $token = Tokens::create();
        $this->pdo
            ->prepare('INSERT INTO passkey_challenges (token_hash, challenge, purpose, user_id, expires_at) VALUES (?, ?, ?, ?, UTC_TIMESTAMP() + INTERVAL ? SECOND)')
            ->execute([Tokens::hash($token), self::toBase64Url($webAuthn->getChallenge()->getBinaryString()), $purpose, $userId, self::CHALLENGE_SECONDS]);
        $options = json_decode(json_encode($args->publicKey, JSON_THROW_ON_ERROR), true, flags: JSON_THROW_ON_ERROR);
        assert(is_array($options));

        return ['challenge' => $token, 'options' => $options];
    }

    /** @return array{challenge: string, userId: int|null}|null the challenge, which works this once */
    private function consumeChallenge(#[\SensitiveParameter] string $token, string $purpose): ?array
    {
        if (!Tokens::isWellFormed($token)) {
            return null;
        }
        $statement = $this->pdo->prepare('SELECT id, challenge, user_id FROM passkey_challenges WHERE token_hash = ? AND purpose = ? AND expires_at > UTC_TIMESTAMP()');
        $statement->execute([Tokens::hash($token), $purpose]);
        $row = $statement->fetch();
        if (!is_array($row) || !is_numeric($row['id']) || !is_string($row['challenge'])) {
            return null;
        }
        $delete = $this->pdo->prepare('DELETE FROM passkey_challenges WHERE id = ?');
        $delete->execute([(int) $row['id']]);
        if ($delete->rowCount() !== 1) {
            return null;
        }

        return ['challenge' => $row['challenge'], 'userId' => is_numeric($row['user_id']) ? (int) $row['user_id'] : null];
    }

    private static function webAuthn(string $rpId): WebAuthn
    {
        return new WebAuthn('Sodeli', $rpId, null, true);
    }

    private static function fromBase64Url(string $value): string
    {
        $decoded = base64_decode(strtr($value, '-_', '+/'), true);

        return $decoded === false ? throw new PasskeyFailed('base64url') : $decoded;
    }

    private static function toBase64Url(string $bytes): string
    {
        return rtrim(strtr(base64_encode($bytes), '+/', '-_'), '=');
    }
}
