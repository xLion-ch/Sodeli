<?php

declare(strict_types=1);

namespace Sodeli\Account;

use Sodeli\Config;

/**
 * The first account, the admin, made while the server has no users, by whoever knows config.php's setup code.
 */
final readonly class Setup
{
    public function __construct(
        private \PDO $pdo,
        private Config $config,
        private Users $users,
        private Passwords $passwords,
    ) {}

    public function isNeeded(): bool
    {
        return $this->users->count() === 0;
    }

    public function isConfigured(): bool
    {
        return $this->config->setupCode !== null;
    }

    public function checkCode(#[\SensitiveParameter] string $code): bool
    {
        return $this->config->setupCode !== null && hash_equals($this->config->setupCode, $code);
    }

    /**
     * Makes the admin, unless someone else did first: a named lock keeps two setups from both finding no users.
     *
     * @return int|null the admin's id, or null when the server has users already
     */
    public function createAdmin(string $email, string $name, #[\SensitiveParameter] string $password): ?int
    {
        $hash = $this->passwords->hash($password);
        $locked = $this->pdo->query("SELECT GET_LOCK('sodeli_setup', 10)");
        if ($locked === false || (int) $locked->fetchColumn() !== 1) {
            throw new \RuntimeException('Setup: the lock was not granted');
        }
        try {
            return $this->isNeeded() ? $this->users->create($email, $name, $hash, true) : null;
        } finally {
            $this->pdo->query("SELECT RELEASE_LOCK('sodeli_setup')");
        }
    }
}
