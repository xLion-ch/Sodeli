<?php

declare(strict_types=1);

namespace Sodeli\Account;

use Sodeli\Sync\Spaces;

final readonly class Users
{
    public function __construct(
        private \PDO $pdo,
        private Spaces $spaces,
    ) {}

    public function count(): int
    {
        $statement = $this->pdo->query('SELECT COUNT(*) FROM users');

        return $statement === false ? 0 : (int) $statement->fetchColumn();
    }

    /** @return int the new user's id. The account comes with its personal space. */
    public function create(string $email, string $name, string $passwordHash, bool $isAdmin): int
    {
        // Both or neither, in the caller's transaction if it has one.
        $own = !$this->pdo->inTransaction() && $this->pdo->beginTransaction();
        try {
            $this->pdo
                ->prepare('INSERT INTO users (email, name, password_hash, is_admin, created_at) VALUES (?, ?, ?, ?, UTC_TIMESTAMP())')
                ->execute([$email, $name, $passwordHash, $isAdmin ? 1 : 0]);
            $id = (int) $this->pdo->lastInsertId();
            $this->spaces->createPersonal($id);
            if ($own) {
                $this->pdo->commit();
            }
        } catch (\Throwable $exception) {
            if ($own) {
                $this->pdo->rollBack();
            }

            throw $exception;
        }

        return $id;
    }

    public function find(int $id): ?User
    {
        $statement = $this->pdo->prepare('SELECT id, email, name, is_admin, totp_enabled_at FROM users WHERE id = ?');
        $statement->execute([$id]);
        $row = $statement->fetch();

        return is_array($row) ? User::fromRow($row) : null;
    }

    /**
     * Every account on the server, by name: whom a space can be shared with. A server serves a family or a team, all
     * invited, so they may see each other.
     *
     * @return list<array{id: int, name: string, email: string}>
     */
    public function listAll(): array
    {
        $statement = $this->pdo->query('SELECT id, name, email FROM users ORDER BY name, id');
        $users = [];
        foreach ($statement === false ? [] : $statement->fetchAll() as $row) {
            assert(is_array($row) && is_numeric($row['id']) && is_string($row['name']) && is_string($row['email']));
            $users[] = ['id' => (int) $row['id'], 'name' => $row['name'], 'email' => $row['email']];
        }

        return $users;
    }

    /**
     * The admins, who hear of new releases.
     *
     * @return list<array{id: int, name: string, email: string}>
     */
    public function admins(): array
    {
        $statement = $this->pdo->query('SELECT id, name, email FROM users WHERE is_admin = 1 ORDER BY id');
        $users = [];
        foreach ($statement === false ? [] : $statement->fetchAll() as $row) {
            assert(is_array($row) && is_numeric($row['id']) && is_string($row['name']) && is_string($row['email']));
            $users[] = ['id' => (int) $row['id'], 'name' => $row['name'], 'email' => $row['email']];
        }

        return $users;
    }

    /** @return array{user: User, passwordHash: string}|null */
    public function findForLogin(string $email): ?array
    {
        $statement = $this->pdo->prepare('SELECT id, email, name, is_admin, totp_enabled_at, password_hash FROM users WHERE email = ?');
        $statement->execute([$email]);
        $row = $statement->fetch();
        if (!is_array($row) || !is_string($row['password_hash'] ?? null)) {
            return null;
        }

        return ['user' => User::fromRow($row), 'passwordHash' => $row['password_hash']];
    }

    public function passwordHash(int $id): ?string
    {
        $statement = $this->pdo->prepare('SELECT password_hash FROM users WHERE id = ?');
        $statement->execute([$id]);
        $hash = $statement->fetchColumn();

        return is_string($hash) ? $hash : null;
    }

    public function updatePasswordHash(int $id, string $passwordHash): void
    {
        $this->pdo->prepare('UPDATE users SET password_hash = ? WHERE id = ?')->execute([$passwordHash, $id]);
    }
}
