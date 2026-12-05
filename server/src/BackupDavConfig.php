<?php

declare(strict_types=1);

namespace Sodeli;

/**
 * The login of the nightly backup's WebDAV (config.php's backup.webdav), for a sync tool to fetch it: a user name and
 * a password of at least 16 characters. Null in Config while either is missing, or the password is shorter: then
 * there's no WebDAV.
 */
final readonly class BackupDavConfig
{
    public function __construct(
        public string $username,
        #[\SensitiveParameter]
        public string $password,
    ) {}

    public static function fromArray(mixed $values): ?self
    {
        $webdav = is_array($values) && is_array($values['webdav'] ?? null) ? $values['webdav'] : [];
        $username = is_string($webdav['username'] ?? null) ? trim($webdav['username']) : '';
        $password = is_string($webdav['password'] ?? null) ? trim($webdav['password']) : '';

        return $username === '' || str_contains($username, ':') || strlen($password) < 16 ? null : new self($username, $password);
    }
}
