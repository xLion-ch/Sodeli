<?php

declare(strict_types=1);

namespace Sodeli\Account;

use Sodeli\Paths;

/**
 * The server's own key, which seals what the database mustn't hold in the clear: the second factor's secrets
 * (TwoFactor). Made on first use and kept in var/secret-key, outside the document root and the tables, as 32 random
 * bytes in Base64. So a copy of the database, or of the tables in a backup, doesn't give the secrets away; the admin's
 * backups carry the key beside the tables, to restore them with.
 *
 * Sealed is AES-256-GCM: Base64 of a 12-byte nonce, the 16-byte tag and the ciphertext.
 */
final readonly class SecretKey
{
    private const string CIPHER = 'aes-256-gcm';

    private function __construct(#[\SensitiveParameter] private string $key) {}

    public static function load(Paths $paths): self
    {
        $file = $paths->secretKey();
        $key = self::decode(is_file($file) ? (string) file_get_contents($file) : '');
        if ($key === null) {
            self::write($file, base64_encode(random_bytes(32)), replace: false);
            $key = self::decode((string) file_get_contents($file)) ?? throw new \RuntimeException("{$file} isn't a key");
        }

        return new self($key);
    }

    /** The key as var/secret-key holds it, for the admin's backup. */
    public static function export(Paths $paths): string
    {
        self::load($paths);

        return trim((string) file_get_contents($paths->secretKey()));
    }

    /** Puts back a backup's key, in place of the server's. False for one that isn't a key. */
    public static function restore(Paths $paths, #[\SensitiveParameter] string $encoded): bool
    {
        if (self::decode($encoded) === null) {
            return false;
        }
        self::write($paths->secretKey(), trim($encoded), replace: true);

        return true;
    }

    public function seal(#[\SensitiveParameter] string $plain): string
    {
        $nonce = random_bytes(12);
        $tag = '';
        $sealed = openssl_encrypt($plain, self::CIPHER, $this->key, OPENSSL_RAW_DATA, $nonce, $tag);
        if ($sealed === false) {
            throw new \RuntimeException("Can't seal");
        }

        return base64_encode($nonce . $tag . $sealed);
    }

    /** What seal() sealed, or null for what this key didn't seal. */
    public function open(string $sealed): ?string
    {
        $bytes = base64_decode($sealed, true);
        if ($bytes === false || strlen($bytes) < 28) {
            return null;
        }
        $plain = openssl_decrypt(substr($bytes, 28), self::CIPHER, $this->key, OPENSSL_RAW_DATA, substr($bytes, 0, 12), substr($bytes, 12, 16));

        return $plain === false ? null : $plain;
    }

    private static function decode(string $encoded): ?string
    {
        $key = base64_decode(trim($encoded), true);

        return is_string($key) && strlen($key) === 32 ? $key : null;
    }

    /** Written whole, then moved into place; without $replace, two requests at once keep the first key. */
    private static function write(string $file, string $encoded, bool $replace): void
    {
        $folder = dirname($file);
        if (!is_dir($folder) && !mkdir($folder, 0o770, true) && !is_dir($folder)) {
            throw new \RuntimeException("Can't make {$folder}");
        }
        $temporary = $file . '.' . bin2hex(random_bytes(4));
        if (file_put_contents($temporary, $encoded . "\n") === false || !chmod($temporary, 0o600)) {
            throw new \RuntimeException("Can't write {$file}");
        }
        // A hard link fails where the file is already there, so a second request keeps the first one's key; where the
        // disk has no hard links, the file is moved into place, as a replacement is.
        if (!$replace && (@link($temporary, $file) || is_file($file))) {
            @unlink($temporary);

            return;
        }
        if (!rename($temporary, $file)) {
            throw new \RuntimeException("Can't write {$file}");
        }
    }
}
