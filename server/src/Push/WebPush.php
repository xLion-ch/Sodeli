<?php

declare(strict_types=1);

namespace Sodeli\Push;

/**
 * Web Push, written by hand on OpenSSL, as TOTP is: a message's payload encrypted for the browser that subscribed
 * (RFC 8291, "aes128gcm" of RFC 8188), and the server identified to the push service by its VAPID key (RFC 8292).
 */
final readonly class WebPush
{
    /** How long a push service keeps a message for a browser that's offline: a day. */
    private const int TTL = 86_400;

    public function __construct(private VapidKeys $vapid) {}

    /**
     * The request that delivers `payload` to a subscription: the endpoint, the headers and the encrypted body.
     * `subject` is how the push service may contact the server: its https:// address, or a mailto: link.
     *
     * @return array{url: string, headers: array<string, string>, body: string}
     */
    public function request(Subscription $subscription, string $payload, string $subject, int $now): array
    {
        return [
            'url' => $subscription->endpoint,
            'headers' => [
                'Content-Type' => 'application/octet-stream',
                'Content-Encoding' => 'aes128gcm',
                'TTL' => (string) self::TTL,
                'Urgency' => 'high',
                'Authorization' => $this->vapidAuthorization($subscription->endpoint, $subject, $now),
            ],
            'body' => self::encrypt($payload, $subscription->p256dh, $subscription->auth),
        ];
    }

    /** RFC 8292: a JWT for the endpoint's origin, signed with the server's key, and that key. */
    public function vapidAuthorization(string $endpoint, string $subject, int $now): string
    {
        $parts = parse_url($endpoint);
        $audience = ($parts['scheme'] ?? 'https') . '://' . ($parts['host'] ?? '') . (isset($parts['port']) ? ':' . $parts['port'] : '');
        $header = Base64Url::encode((string) json_encode(['typ' => 'JWT', 'alg' => 'ES256']));
        $claims = Base64Url::encode((string) json_encode(['aud' => $audience, 'exp' => $now + 12 * 3600, 'sub' => $subject], JSON_UNESCAPED_SLASHES));
        $signature = EcKeys::sign("{$header}.{$claims}", $this->vapid->privateKey());

        return "vapid t={$header}.{$claims}." . Base64Url::encode($signature) . ', k=' . Base64Url::encode($this->vapid->publicKey);
    }

    /**
     * RFC 8291: the payload encrypted for the browser's public key and auth secret, in one aes128gcm record, behind its
     * header (salt, record size, the server's ephemeral public key). The ephemeral key and the salt are new each time;
     * the tests pass the RFC's.
     */
    public static function encrypt(
        string $payload,
        string $browserPublic,
        #[\SensitiveParameter]
        string $authSecret,
        ?\OpenSSLAsymmetricKey $ephemeral = null,
        ?string $salt = null,
    ): string {
        $browserKey = EcKeys::publicKey($browserPublic) ?? throw new \InvalidArgumentException('Not a P-256 public key');
        if ($ephemeral === null) {
            $key = openssl_pkey_new(['curve_name' => 'prime256v1', 'private_key_type' => OPENSSL_KEYTYPE_EC]);
            $ephemeral = $key !== false ? $key : throw new \RuntimeException('OpenSSL could not make a P-256 key');
        }
        $salt ??= random_bytes(16);
        $serverPublic = EcKeys::publicPoint($ephemeral);

        $shared = EcKeys::sharedSecret($ephemeral, $browserKey);
        $prkKey = hash_hmac('sha256', $shared, $authSecret, true);
        $ikm = hash_hmac('sha256', "WebPush: info\0" . $browserPublic . $serverPublic . "\x01", $prkKey, true);
        $prk = hash_hmac('sha256', $ikm, $salt, true);
        $cek = substr(hash_hmac('sha256', "Content-Encoding: aes128gcm\0\x01", $prk, true), 0, 16);
        $nonce = substr(hash_hmac('sha256', "Content-Encoding: nonce\0\x01", $prk, true), 0, 12);

        // One record, the last: the payload and its delimiter, without padding.
        $ciphertext = openssl_encrypt($payload . "\x02", 'aes-128-gcm', $cek, OPENSSL_RAW_DATA, $nonce, $tag);
        if ($ciphertext === false) {
            throw new \RuntimeException('OpenSSL could not encrypt');
        }

        return $salt . pack('N', 4096) . chr(strlen($serverPublic)) . $serverPublic . $ciphertext . $tag;
    }
}
