<?php

declare(strict_types=1);

namespace Sodeli\Account;

use Sodeli\Database\Migrator;
use Sodeli\Install\InstallCode;

/**
 * The first account, the admin, made while the server has no users, by whoever has the install code
 * (Install\InstallCode), which is deleted then. The database is migrated first, since an admin who uploaded config.php
 * by FTP comes here with an empty one.
 */
final readonly class Setup
{
    public function __construct(
        private \PDO $pdo,
        private Users $users,
        private Passwords $passwords,
        private Migrator $migrator,
        private InstallCode $code,
    ) {}

    /** Whether there is no admin yet: also when the database is empty, not migrated yet. */
    public function isNeeded(): bool
    {
        $table = $this->pdo->query("SHOW TABLES LIKE 'users'");

        return $table === false || $table->fetchColumn() === false || $this->users->count() === 0;
    }

    /** Brings the database up to date, before the admin or a restore is made. */
    public function migrate(): void
    {
        $this->migrator->migrate();
    }

    /** Once the admin exists, the install code goes. */
    public function finish(): void
    {
        $this->code->delete();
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
