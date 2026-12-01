<?php

declare(strict_types=1);

namespace Sodeli\Push;

use Sodeli\Paths;

/**
 * The server's VAPID key pair, which identifies it to push services. Made on first use and kept in var/push-key.pem,
 * outside the document root; browsers subscribe with its public key, so it stays as long as the server.
 */
final readonly class VapidKeys
{
    public function __construct(
        #[\SensitiveParameter]
        public string $privatePem,
        /** The public point, 65 bytes. */
        public string $publicKey,
    ) {}

    public static function load(Paths $paths): self
    {
        $file = $paths->pushKey();
        $pem = is_file($file) ? file_get_contents($file) : false;
        if (!is_string($pem) || $pem === '') {
            $pem = EcKeys::generate()['private'];
            $folder = dirname($file);
            if (!is_dir($folder) && !mkdir($folder, 0o770, true) && !is_dir($folder)) {
                throw new \RuntimeException("Can't make {$folder}");
            }
            // Written whole, then moved into place: two requests at once keep one of the keys, never half of one.
            $temporary = $file . '.' . bin2hex(random_bytes(4));
            if (file_put_contents($temporary, $pem) === false || !chmod($temporary, 0o600) || !rename($temporary, $file)) {
                throw new \RuntimeException("Can't write {$file}");
            }
            $pem = (string) file_get_contents($file);
        }
        $key = openssl_pkey_get_private($pem);
        if ($key === false) {
            throw new \RuntimeException("{$file} isn't a private key");
        }

        return new self($pem, EcKeys::publicPoint($key));
    }

    public function privateKey(): \OpenSSLAsymmetricKey
    {
        $key = openssl_pkey_get_private($this->privatePem);

        return $key !== false ? $key : throw new \RuntimeException('The VAPID key is broken');
    }
}
