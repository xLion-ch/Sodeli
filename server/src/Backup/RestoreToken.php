<?php

declare(strict_types=1);

namespace Sodeli\Backup;

use Sodeli\Account\Tokens;
use Sodeli\Paths;

/**
 * A restore of the server under way: begun with the setup code on a server without users, it lasts until it's
 * finished, through many requests, each with its token. While it lasts, it can begin again, which empties what it
 * restored so far: an interrupted restore starts over. Only the token's SHA-256 is kept, in var/.
 */
final readonly class RestoreToken
{
    public function __construct(private Paths $paths) {}

    public function isPending(): bool
    {
        return is_file($this->paths->restoreToken());
    }

    /** @return string a new token, which replaces any other */
    public function begin(): string
    {
        $token = Tokens::create();
        $folder = dirname($this->paths->restoreToken());
        if (!is_dir($folder) && !@mkdir($folder, 0o750, true) && !is_dir($folder)) {
            throw new \RuntimeException("Can't make {$folder}");
        }
        if (file_put_contents($this->paths->restoreToken(), Tokens::hash($token)) === false) {
            throw new \RuntimeException("Can't write the restore's token");
        }

        return $token;
    }

    public function check(#[\SensitiveParameter] string $token): bool
    {
        $expected = $this->isPending() ? trim((string) file_get_contents($this->paths->restoreToken())) : '';

        return strlen($expected) === 64 && Tokens::isWellFormed($token) && hash_equals($expected, Tokens::hash($token));
    }

    public function finish(): void
    {
        @unlink($this->paths->restoreToken());
    }
}
