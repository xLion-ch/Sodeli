<?php

declare(strict_types=1);

namespace Sodeli\Sync;

use Sodeli\Account\Tokens;

/**
 * Spaces and their members. A space is what syncs: every record and change belongs to one, and the server checks
 * membership on every push and pull. A device may make a space offline, with an id of its own: the server makes it,
 * with its creator as owner, on the first push to it. Its owners share it with the server's other users, as owners,
 * editors or readers; an account's personal space is its own alone.
 */
final readonly class Spaces
{
    public const string ID = '/^[A-Za-z0-9_-]{22}$/';

    public function __construct(private \PDO $pdo) {}

    /** Every account's own space, made with it. */
    public function createPersonal(int $userId): string
    {
        $id = substr(Tokens::create(), 0, 22);
        $this->pdo->prepare('INSERT INTO spaces (id, personal_of, created_at) VALUES (?, ?, UTC_TIMESTAMP())')->execute([$id, $userId]);
        $this->addMember($id, $userId, Role::Owner);

        return $id;
    }

    /** @return bool whether it made the space; false when the id is taken */
    public function create(string $id, int $ownerId): bool
    {
        try {
            $this->pdo->prepare('INSERT INTO spaces (id, created_at) VALUES (?, UTC_TIMESTAMP())')->execute([$id]);
        } catch (\PDOException $exception) {
            // 23000: the id is taken.
            if ($exception->getCode() === '23000') {
                return false;
            }

            throw $exception;
        }
        $this->addMember($id, $ownerId, Role::Owner);

        return true;
    }

    /** The user's role in the space, or null when they aren't a member, or it doesn't exist. */
    public function role(string $spaceId, int $userId): ?Role
    {
        $statement = $this->pdo->prepare('SELECT role FROM space_members WHERE space_id = ? AND user_id = ?');
        $statement->execute([$spaceId, $userId]);
        $role = $statement->fetchColumn();

        return is_string($role) ? Role::from($role) : null;
    }

    public function exists(string $spaceId): bool
    {
        $statement = $this->pdo->prepare('SELECT 1 FROM spaces WHERE id = ?');
        $statement->execute([$spaceId]);

        return $statement->fetchColumn() !== false;
    }

    /**
     * The user's spaces, their personal one first, and whether each is encrypted (Account\Encryption).
     *
     * @return list<array{id: string, role: string, personal: bool, encrypted: bool}>
     */
    public function listForUser(int $userId): array
    {
        $statement = $this->pdo->prepare(
            'SELECT s.id, m.role, s.personal_of, s.encrypted FROM space_members m JOIN spaces s ON s.id = m.space_id'
            . ' WHERE m.user_id = ? ORDER BY s.personal_of IS NULL, s.created_at, s.id',
        );
        $statement->execute([$userId]);
        $spaces = [];
        foreach ($statement->fetchAll() as $row) {
            assert(is_array($row) && is_string($row['id']) && is_string($row['role']));
            $spaces[] = [
                'id' => $row['id'],
                'role' => $row['role'],
                'personal' => is_numeric($row['personal_of']) && (int) $row['personal_of'] === $userId,
                'encrypted' => is_numeric($row['encrypted']) && (int) $row['encrypted'] === 1,
            ];
        }

        return $spaces;
    }

    /** The space's name, as its record of type "space" holds it; "" for none yet. */
    public function name(string $spaceId): string
    {
        $statement = $this->pdo->prepare("SELECT fields FROM records WHERE space_id = ? AND id = ? AND type = 'space'");
        $statement->execute([$spaceId, $spaceId]);
        $json = $statement->fetchColumn();
        $fields = is_string($json) ? json_decode($json, true) : null;

        return is_array($fields) && is_string($fields['name'] ?? null) ? $fields['name'] : '';
    }

    /** Whether the space is an account's personal space, which isn't shared. */
    public function isPersonal(string $spaceId): bool
    {
        $statement = $this->pdo->prepare('SELECT personal_of IS NOT NULL FROM spaces WHERE id = ?');
        $statement->execute([$spaceId]);

        return (bool) $statement->fetchColumn();
    }

    /** @return list<array{id: int, name: string, email: string, role: string}> the space's members, owners first, by name */
    public function members(string $spaceId): array
    {
        $statement = $this->pdo->prepare(
            'SELECT u.id, u.name, u.email, m.role FROM space_members m JOIN users u ON u.id = m.user_id'
            . " WHERE m.space_id = ? ORDER BY FIELD(m.role, 'owner', 'editor', 'reader'), u.name, u.id",
        );
        $statement->execute([$spaceId]);
        $members = [];
        foreach ($statement->fetchAll() as $row) {
            assert(is_array($row) && is_numeric($row['id']) && is_string($row['name']) && is_string($row['email']) && is_string($row['role']));
            $members[] = ['id' => (int) $row['id'], 'name' => $row['name'], 'email' => $row['email'], 'role' => $row['role']];
        }

        return $members;
    }

    /** @return bool whether they became a member; false when they are one already */
    public function share(string $spaceId, int $userId, Role $role): bool
    {
        try {
            $this->addMember($spaceId, $userId, $role);
        } catch (\PDOException $exception) {
            if ($exception->getCode() === '23000') {
                return false;
            }

            throw $exception;
        }

        return true;
    }

    /**
     * Changes a member's role. Answers false when they aren't a member, and throws LastOwner rather than leave the
     * space without an owner.
     */
    public function setRole(string $spaceId, int $userId, Role $role): bool
    {
        return $this->locked($spaceId, function () use ($spaceId, $userId, $role): bool {
            $current = $this->role($spaceId, $userId);
            if ($current === null) {
                return false;
            }
            if ($current === Role::Owner && $role !== Role::Owner && $this->owners($spaceId) === 1) {
                throw new LastOwner();
            }
            $this->pdo->prepare('UPDATE space_members SET role = ? WHERE space_id = ? AND user_id = ?')->execute([$role->value, $spaceId, $userId]);

            return true;
        });
    }

    /**
     * Takes a member out of the space, and the links they made to its pages with them (ShareLinks). Answers false when
     * they aren't a member, and throws LastOwner rather than leave the space without an owner.
     */
    public function removeMember(string $spaceId, int $userId): bool
    {
        return $this->locked($spaceId, function () use ($spaceId, $userId): bool {
            $current = $this->role($spaceId, $userId);
            if ($current === null) {
                return false;
            }
            if ($current === Role::Owner && $this->owners($spaceId) === 1) {
                throw new LastOwner();
            }
            $this->pdo->prepare('DELETE FROM space_members WHERE space_id = ? AND user_id = ?')->execute([$spaceId, $userId]);
            $this->pdo->prepare('DELETE FROM share_links WHERE space_id = ? AND created_by = ?')->execute([$spaceId, $userId]);

            return true;
        });
    }

    private function owners(string $spaceId): int
    {
        $statement = $this->pdo->prepare("SELECT COUNT(*) FROM space_members WHERE space_id = ? AND role = 'owner'");
        $statement->execute([$spaceId]);

        return (int) $statement->fetchColumn();
    }

    /**
     * Runs `work` in a transaction that holds the space's row, so that two owners demoting each other at once can't
     * both succeed and leave it without one.
     *
     * @template T
     *
     * @param callable(): T $work
     *
     * @return T
     */
    private function locked(string $spaceId, callable $work): mixed
    {
        $this->pdo->beginTransaction();
        try {
            $this->pdo->prepare('SELECT id FROM spaces WHERE id = ? FOR UPDATE')->execute([$spaceId]);
            $result = $work();
            $this->pdo->commit();
        } catch (\Throwable $exception) {
            $this->pdo->rollBack();

            throw $exception;
        }

        return $result;
    }

    private function addMember(string $spaceId, int $userId, Role $role): void
    {
        $this->pdo
            ->prepare('INSERT INTO space_members (space_id, user_id, role, created_at) VALUES (?, ?, ?, UTC_TIMESTAMP())')
            ->execute([$spaceId, $userId, $role->value]);
    }
}
