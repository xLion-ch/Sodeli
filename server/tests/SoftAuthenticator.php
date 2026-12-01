<?php

declare(strict_types=1);

namespace Sodeli\Tests;

/**
 * A passkey in software, for the tests: a P-256 key pair that answers WebAuthn's create() and get() as a browser's
 * PublicKeyCredential.toJSON() would, with "none" attestation.
 */
final class SoftAuthenticator
{
    public readonly string $credentialId;
    private \OpenSSLAsymmetricKey $key;
    private int $signCount = 0;
    private ?string $userHandle = null;

    /** The page's origin, as the browser reports it in the client data. */
    public string $origin = 'https://sodeli.test';

    public function __construct()
    {
        $key = openssl_pkey_new(['curve_name' => 'prime256v1', 'private_key_type' => OPENSSL_KEYTYPE_EC]);
        if ($key === false) {
            throw new \RuntimeException('openssl');
        }
        $this->key = $key;
        $this->credentialId = random_bytes(16);
    }

    /**
     * @param array<mixed> $options the server's options for create()
     *
     * @return array<string, mixed>
     */
    public function create(array $options): array
    {
        $rp = $options['rp'] ?? null;
        $user = $options['user'] ?? null;
        assert(is_array($rp) && is_string($rp['id']) && is_array($user) && is_string($user['id']) && is_string($options['challenge']));
        $this->userHandle = $user['id'];
        $details = openssl_pkey_get_details($this->key);
        assert(is_array($details) && is_array($details['ec']) && is_string($details['ec']['x']) && is_string($details['ec']['y']));
        // OpenSSL drops leading zero bytes; COSE wants both coordinates at their full 32.
        $x = str_pad($details['ec']['x'], 32, "\0", STR_PAD_LEFT);
        $y = str_pad($details['ec']['y'], 32, "\0", STR_PAD_LEFT);
        $cose = self::cborMap([1 => 2, 3 => -7, -1 => 1, -2 => self::bytes($x), -3 => self::bytes($y)]);
        $authData = hash('sha256', $rp['id'], true)
            . chr(0x45) // user present, user verified, attested credential data
            . pack('N', $this->signCount)
            . str_repeat("\0", 16) // AAGUID
            . pack('n', strlen($this->credentialId)) . $this->credentialId
            . self::cbor($cose);
        $attestation = self::cborMap(['fmt' => 'none', 'attStmt' => self::cborMap([]), 'authData' => self::bytes($authData)]);

        return [
            'id' => self::b64($this->credentialId),
            'rawId' => self::b64($this->credentialId),
            'type' => 'public-key',
            'response' => [
                'clientDataJSON' => self::b64($this->clientData('webauthn.create', $options['challenge'])),
                'attestationObject' => self::b64(self::cbor($attestation)),
            ],
        ];
    }

    /**
     * @param array<mixed> $options the server's options for get()
     *
     * @return array<string, mixed>
     */
    public function get(array $options, ?string $rpId = null): array
    {
        assert(is_string($options['rpId']) && is_string($options['challenge']));
        $authData = hash('sha256', $rpId ?? $options['rpId'], true) . chr(0x05) . pack('N', ++$this->signCount);
        $clientData = $this->clientData('webauthn.get', $options['challenge']);
        openssl_sign($authData . hash('sha256', $clientData, true), $signature, $this->key, OPENSSL_ALGO_SHA256);
        assert(is_string($signature));

        return [
            'id' => self::b64($this->credentialId),
            'rawId' => self::b64($this->credentialId),
            'type' => 'public-key',
            'response' => [
                'clientDataJSON' => self::b64($clientData),
                'authenticatorData' => self::b64($authData),
                'signature' => self::b64($signature),
                'userHandle' => $this->userHandle,
            ],
        ];
    }

    private function clientData(string $type, string $challenge): string
    {
        return json_encode(['type' => $type, 'challenge' => $challenge, 'origin' => $this->origin, 'crossOrigin' => false], JSON_THROW_ON_ERROR | JSON_UNESCAPED_SLASHES);
    }

    private static function b64(string $bytes): string
    {
        return rtrim(strtr(base64_encode($bytes), '+/', '-_'), '=');
    }

    // A little CBOR (RFC 8949): maps, text, byte strings and small integers, which is all WebAuthn needs here.
    // Byte strings and encoded maps travel as objects, so they can't be mistaken for text.

    /** @param array<int|string, mixed> $map */
    private static function cborMap(array $map): \stdClass
    {
        $out = self::head(5, count($map));
        foreach ($map as $key => $value) {
            $out .= self::cbor($key) . self::cbor($value);
        }
        $encoded = new \stdClass();
        $encoded->cbor = $out;

        return $encoded;
    }

    private static function bytes(string $bytes): \stdClass
    {
        $wrapped = new \stdClass();
        $wrapped->bytes = $bytes;

        return $wrapped;
    }

    private static function cbor(mixed $value): string
    {
        return match (true) {
            is_int($value) && $value >= 0 => self::head(0, $value),
            is_int($value) => self::head(1, -1 - $value),
            is_string($value) => self::head(3, strlen($value)) . $value,
            $value instanceof \stdClass && isset($value->cbor) && is_string($value->cbor) => $value->cbor,
            $value instanceof \stdClass && isset($value->bytes) && is_string($value->bytes) => self::head(2, strlen($value->bytes)) . $value->bytes,
            default => throw new \InvalidArgumentException('cbor'),
        };
    }

    private static function head(int $major, int $length): string
    {
        $type = $major << 5;

        return match (true) {
            $length < 24 => chr($type | $length),
            $length < 256 => chr($type | 24) . chr($length),
            $length < 65536 => chr($type | 25) . pack('n', $length),
            default => chr($type | 26) . pack('N', $length),
        };
    }
}
