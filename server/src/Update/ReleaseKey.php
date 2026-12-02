<?php

declare(strict_types=1);

namespace Sodeli\Update;

/**
 * The public keys a release's manifest (sodeli-server.json) must be signed with, Ed25519, base64: the release job in
 * .github/workflows/ci.yml signs it with SODELI_RELEASE_KEY, which only the release environment has. A server installs
 * no update another key signed.
 *
 * To change the key: add the new one here and release; once servers have that release, sign with the new key and
 * remove the old one. server/install/sodeli-install.php carries the same keys (ReleaseKeyTest checks it).
 */
final class ReleaseKey
{
    /** @var list<string> */
    public const array KEYS = [
        '8zywQ1ME8acWB69SpW7RbaRst0J66E64/xrZiFFZZEA=',
    ];

    /**
     * Whether $signature (base64, as in sodeli-server.json.sig) signs $message with one of the keys, or with $extra.
     */
    public static function verifies(string $message, string $signature, ?string $extra = null): bool
    {
        $raw = base64_decode(trim($signature), true);
        if ($raw === false || strlen($raw) !== SODIUM_CRYPTO_SIGN_BYTES) {
            return false;
        }
        foreach ([...self::KEYS, ...($extra === null ? [] : [$extra])] as $key) {
            $public = base64_decode($key, true);
            if ($public !== false && strlen($public) === SODIUM_CRYPTO_SIGN_PUBLICKEYBYTES
                && sodium_crypto_sign_verify_detached($raw, $message, $public)) {
                return true;
            }
        }

        return false;
    }
}
