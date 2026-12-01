<?php

declare(strict_types=1);

namespace Sodeli\Push;

/**
 * P-256 keys between Web Push's raw forms and OpenSSL's: a public key as its uncompressed point (65 bytes, 0x04, x, y),
 * a private key as its 32-byte scalar, an ECDSA signature as r and s (64 bytes) rather than DER.
 */
final class EcKeys
{
    /** SubjectPublicKeyInfo for a P-256 key, up to the point. */
    private const string SPKI_PREFIX = '3059301306072a8648ce3d020106082a8648ce3d030107034200';

    /**
     * A new key pair: the private key as PEM, and the public point.
     *
     * @return array{private: string, public: string}
     */
    public static function generate(): array
    {
        $key = openssl_pkey_new(['curve_name' => 'prime256v1', 'private_key_type' => OPENSSL_KEYTYPE_EC]);
        if ($key === false || !openssl_pkey_export($key, $pem)) {
            throw new \RuntimeException('OpenSSL could not make a P-256 key');
        }
        assert(is_string($pem));

        return ['private' => $pem, 'public' => self::publicPoint($key)];
    }

    /** A key's public point, 65 bytes. */
    public static function publicPoint(\OpenSSLAsymmetricKey $key): string
    {
        $details = openssl_pkey_get_details($key);
        $ec = is_array($details) && is_array($details['ec'] ?? null) ? $details['ec'] : [];
        $x = $ec['x'] ?? null;
        $y = $ec['y'] ?? null;
        if (!is_string($x) || !is_string($y)) {
            throw new \RuntimeException('Not a P-256 key');
        }

        return "\x04" . str_pad($x, 32, "\0", STR_PAD_LEFT) . str_pad($y, 32, "\0", STR_PAD_LEFT);
    }

    /** A public point as OpenSSL's key, or null for what isn't one on P-256. */
    public static function publicKey(string $point): ?\OpenSSLAsymmetricKey
    {
        if (strlen($point) !== 65 || $point[0] !== "\x04") {
            return null;
        }
        $der = hex2bin(self::SPKI_PREFIX) . $point;
        $pem = "-----BEGIN PUBLIC KEY-----\n" . chunk_split(base64_encode($der), 64, "\n") . "-----END PUBLIC KEY-----\n";
        $key = openssl_pkey_get_public($pem);

        return $key === false ? null : $key;
    }

    /** A private scalar as OpenSSL's key (SEC1, without its public point, which OpenSSL works out). */
    public static function privateKey(#[\SensitiveParameter] string $scalar): \OpenSSLAsymmetricKey
    {
        $der = hex2bin('30310201010420') . $scalar . hex2bin('a00a06082a8648ce3d030107');
        $pem = "-----BEGIN EC PRIVATE KEY-----\n" . chunk_split(base64_encode($der), 64, "\n") . "-----END EC PRIVATE KEY-----\n";
        $key = openssl_pkey_get_private($pem);
        if ($key === false) {
            throw new \RuntimeException('Not a P-256 private key');
        }

        return $key;
    }

    /** ECDH: the shared secret of a private key and another's public key, 32 bytes. */
    public static function sharedSecret(\OpenSSLAsymmetricKey $private, \OpenSSLAsymmetricKey $public): string
    {
        $secret = openssl_pkey_derive($public, $private);
        if ($secret === false) {
            throw new \RuntimeException('OpenSSL could not derive the shared secret');
        }

        return $secret;
    }

    /** ES256: an ECDSA signature with SHA-256, as r and s, 32 bytes each. */
    public static function sign(string $data, \OpenSSLAsymmetricKey $private): string
    {
        if (!openssl_sign($data, $der, $private, OPENSSL_ALGO_SHA256) || !is_string($der)) {
            throw new \RuntimeException('OpenSSL could not sign');
        }
        // SEQUENCE { INTEGER r, INTEGER s }, each with its sign byte when its high bit is set.
        $offset = 2 + (ord($der[1]) > 0x80 ? ord($der[1]) - 0x80 : 0);
        $parts = [];
        for ($i = 0; $i < 2; $i++) {
            $length = ord($der[$offset + 1]);
            $parts[] = str_pad(ltrim(substr($der, $offset + 2, $length), "\0"), 32, "\0", STR_PAD_LEFT);
            $offset += 2 + $length;
        }

        return $parts[0] . $parts[1];
    }

    /** An ES256 signature (r and s) back as DER, to verify it with OpenSSL. */
    public static function signatureToDer(string $signature): string
    {
        $integer = static function (string $bytes): string {
            $bytes = ltrim($bytes, "\0");
            if ($bytes === '' || ord($bytes[0]) >= 0x80) {
                $bytes = "\0" . $bytes;
            }

            return "\x02" . chr(strlen($bytes)) . $bytes;
        };
        $body = $integer(substr($signature, 0, 32)) . $integer(substr($signature, 32, 32));

        return "\x30" . chr(strlen($body)) . $body;
    }
}
