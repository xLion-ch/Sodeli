<?php

declare(strict_types=1);

namespace Sodeli\Deploy;

/**
 * The deploy's one-time token. The deploy uploads the SHA-256 of a fresh random token to var/deploy-token, then calls
 * POST /api/deploy/migrate with the token itself. The token holds once: checking it deletes the file, whatever the
 * outcome, so the endpoint answers 404 again until the next deploy.
 */
final readonly class DeployToken
{
    public function __construct(private string $file) {}

    public function isPending(): bool
    {
        return is_file($this->file);
    }

    public function consume(#[\SensitiveParameter] string $token): bool
    {
        $expected = is_file($this->file) ? trim((string) file_get_contents($this->file)) : '';
        @unlink($this->file);

        return strlen($expected) === 64 && $token !== '' && hash_equals($expected, hash('sha256', $token));
    }
}
