<?php

declare(strict_types=1);

namespace Sodeli\Account;

use Sodeli\Sync\Files;

/**
 * Takes an account off the server, as its admin does:
 *
 * - Spaces no one else is a member of go, with their pages, versions and files (its encrypted ones among them, which
 *   only ever have one member).
 * - In spaces shared with others, they keep everything. Where the account was the last owner, the member there longest
 *   becomes owner, so no space is left without one.
 * - Its links go (ShareLinks), and with the account its devices, calendar passwords, passkeys, and the rest that's
 *   only its own. Changes and files it made in shared spaces stay, by no one.
 */
final readonly class UserRemoval
{
    public function __construct(
        private \PDO $pdo,
        private Files $files,
    ) {}

    /** @return bool whether there was such an account */
    public function remove(int $userId): bool
    {
        $this->pdo->beginTransaction();
        try {
            $user = $this->pdo->prepare('SELECT id FROM users WHERE id = ? FOR UPDATE');
            $user->execute([$userId]);
            if ($user->fetchColumn() === false) {
                $this->pdo->rollBack();

                return false;
            }
            $gone = [];
            foreach ($this->memberships($userId) as $spaceId => $role) {
                $others = $this->pdo->prepare(
                    'SELECT user_id, role FROM space_members WHERE space_id = ? AND user_id <> ? ORDER BY created_at, user_id FOR UPDATE',
                );
                $others->execute([$spaceId, $userId]);
                $rows = $others->fetchAll(\PDO::FETCH_ASSOC);
                if ($rows === []) {
                    $gone[$spaceId] = $this->fileIds($spaceId);
                    continue;
                }
                $owned = array_filter($rows, static fn(mixed $row): bool => is_array($row) && $row['role'] === 'owner');
                $first = $rows[0];
                if ($role === 'owner' && $owned === [] && is_array($first) && is_numeric($first['user_id'])) {
                    $this->pdo
                        ->prepare("UPDATE space_members SET role = 'owner' WHERE space_id = ? AND user_id = ?")
                        ->execute([$spaceId, (int) $first['user_id']]);
                }
            }
            $deleteSpace = $this->pdo->prepare('DELETE FROM spaces WHERE id = ?');
            foreach (array_keys($gone) as $spaceId) {
                $deleteSpace->execute([(string) $spaceId]);
            }
            $this->pdo->prepare('DELETE FROM share_links WHERE created_by = ?')->execute([$userId]);
            $this->pdo->prepare('DELETE FROM users WHERE id = ?')->execute([$userId]);
            $this->pdo->commit();
        } catch (\Throwable $error) {
            if ($this->pdo->inTransaction()) {
                $this->pdo->rollBack();
            }

            throw $error;
        }

        // The files of the spaces that went, once the database no longer knows them.
        foreach ($gone as $spaceId => $ids) {
            foreach ($ids as $id) {
                @unlink($this->files->path((string) $spaceId, $id));
            }
            @rmdir(dirname($this->files->path((string) $spaceId, 'x')));
        }

        return true;
    }

    /** @return array<string, string> the account's spaces, with its role in each */
    private function memberships(int $userId): array
    {
        $statement = $this->pdo->prepare('SELECT space_id, role FROM space_members WHERE user_id = ? FOR UPDATE');
        $statement->execute([$userId]);
        $spaces = [];
        foreach ($statement->fetchAll(\PDO::FETCH_ASSOC) as $row) {
            assert(is_array($row) && is_string($row['space_id']) && is_string($row['role']));
            $spaces[$row['space_id']] = $row['role'];
        }

        return $spaces;
    }

    /** @return list<string> */
    private function fileIds(string $spaceId): array
    {
        $statement = $this->pdo->prepare('SELECT id FROM files WHERE space_id = ?');
        $statement->execute([$spaceId]);

        return array_values(array_filter($statement->fetchAll(\PDO::FETCH_COLUMN), is_string(...)));
    }
}
