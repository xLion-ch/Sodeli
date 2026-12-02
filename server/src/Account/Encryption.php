<?php

declare(strict_types=1);

namespace Sodeli\Account;

use Sodeli\Sync\Files;

/**
 * An account's encryption, which its devices do: the server only keeps its state, the salt its
 * devices derive their keys with, and the check, a known text sealed with the key, which tells a device whether a key
 * is the account's. It never sees the key.
 *
 * Off, it's turned on in two steps: `start` (enabling), which marks every space the account alone is a member of as
 * encrypted, so that from then on the server refuses plaintext into them, while one device rewrites them; then
 * `finish` (on). Turning it off is the same the other way round: `disable` (disabling), the device rewrites them in
 * plaintext and unmarks them, then `finish` (off), which forgets the salt and the check. `reset`, for a key that's
 * lost, deletes what's encrypted on the server and starts over with a new key, from what a device still has.
 */
final readonly class Encryption
{
    public const string OFF = 'off';
    public const string ENABLING = 'enabling';
    public const string ON = 'on';
    public const string DISABLING = 'disabling';

    /** A salt: 16 bytes or more, as base64url. */
    public const string SALT = '/^[A-Za-z0-9_-]{22,64}$/';

    /** A check: a sealed value (Sync\Encryption::SEALED) of the known text. */
    public const string CHECK = '/^enc1:[A-Za-z0-9_-]{40,250}$/';

    public function __construct(
        private \PDO $pdo,
        private Files $files,
    ) {}

    /** @return array{state: string, salt: ?string, check: ?string} */
    public function of(int $userId): array
    {
        $statement = $this->pdo->prepare('SELECT encryption, encryption_salt, encryption_check FROM users WHERE id = ?');
        $statement->execute([$userId]);
        $row = $statement->fetch(\PDO::FETCH_ASSOC);
        if (!is_array($row)) {
            return ['state' => self::OFF, 'salt' => null, 'check' => null];
        }

        return [
            'state' => is_string($row['encryption']) ? $row['encryption'] : self::OFF,
            'salt' => is_string($row['encryption_salt']) ? $row['encryption_salt'] : null,
            'check' => is_string($row['encryption_check']) ? $row['encryption_check'] : null,
        ];
    }

    /** Whether the account's devices may be rewriting what the server has: it isn't off. */
    public function isRewriting(int $userId): bool
    {
        return $this->of($userId)['state'] !== self::OFF;
    }

    /**
     * Turns it on, from off: the salt and the check are kept, and the spaces the account alone is a member of are
     * marked as encrypted.
     *
     * @return bool false when it isn't off
     */
    public function start(int $userId, string $salt, string $check): bool
    {
        return $this->locked($userId, function () use ($userId, $salt, $check): bool {
            if ($this->of($userId)['state'] !== self::OFF) {
                return false;
            }
            $this->pdo
                ->prepare('UPDATE users SET encryption = ?, encryption_salt = ?, encryption_check = ? WHERE id = ?')
                ->execute([self::ENABLING, $salt, $check, $userId]);
            foreach ($this->ownSpaces($userId) as $spaceId) {
                $this->pdo->prepare('UPDATE spaces SET encrypted = 1 WHERE id = ?')->execute([$spaceId]);
            }

            return true;
        });
    }

    /**
     * Turns it off, from on or while it's being turned on: the spaces stay marked until the device rewrote and
     * unmarked each.
     *
     * @return bool false when it's off already, or being turned off
     */
    public function disable(int $userId): bool
    {
        return $this->locked($userId, function () use ($userId): bool {
            if (!in_array($this->of($userId)['state'], [self::ON, self::ENABLING], true)) {
                return false;
            }
            $this->pdo->prepare('UPDATE users SET encryption = ? WHERE id = ?')->execute([self::DISABLING, $userId]);

            return true;
        });
    }

    /**
     * Ends a rewrite: enabling becomes on, and disabling off, which forgets the salt and the check, once no space of
     * the account's is encrypted any more.
     *
     * @return string|null the state now; null when nothing was being rewritten, or spaces are still encrypted
     */
    public function finish(int $userId): ?string
    {
        return $this->locked($userId, function () use ($userId): ?string {
            $state = $this->of($userId)['state'];
            if ($state === self::ENABLING) {
                $this->pdo->prepare('UPDATE users SET encryption = ? WHERE id = ?')->execute([self::ON, $userId]);

                return self::ON;
            }
            if ($state !== self::DISABLING || $this->encryptedSpaces($userId) !== []) {
                return null;
            }
            $this->pdo
                ->prepare('UPDATE users SET encryption = ?, encryption_salt = NULL, encryption_check = NULL WHERE id = ?')
                ->execute([self::OFF, $userId]);

            return self::OFF;
        });
    }

    /**
     * For a lost key: deletes everything of the account's encrypted spaces on the server (their records, changes,
     * versions, files and reminders), which no one can read any more, and starts over with a new salt and check, as
     * enabling. The device then rewrites what it has. The spaces' other devices start over too (compacted_seq).
     *
     * @return bool false when it's off
     */
    public function reset(int $userId, string $salt, string $check): bool
    {
        $files = [];
        $done = $this->locked($userId, function () use ($userId, $salt, $check, &$files): bool {
            if ($this->of($userId)['state'] === self::OFF) {
                return false;
            }
            $max = $this->pdo->prepare('SELECT COALESCE(MAX(seq), 0) FROM changes');
            $max->execute();
            $latest = (int) $max->fetchColumn();
            foreach ($this->encryptedSpaces($userId) as $spaceId) {
                $list = $this->pdo->prepare('SELECT id FROM files WHERE space_id = ?');
                $list->execute([$spaceId]);
                foreach (self::column($list) as $id) {
                    $files[] = [$spaceId, $id];
                }
                foreach (['records', 'changes', 'versions', 'files', 'reminders'] as $table) {
                    $this->pdo->prepare("DELETE FROM {$table} WHERE space_id = ?")->execute([$spaceId]);
                }
                $this->pdo->prepare('UPDATE spaces SET compacted_seq = GREATEST(compacted_seq, ?) WHERE id = ?')->execute([$latest, $spaceId]);
            }
            $this->pdo
                ->prepare('UPDATE users SET encryption = ?, encryption_salt = ?, encryption_check = ? WHERE id = ?')
                ->execute([self::ENABLING, $salt, $check, $userId]);

            return true;
        });
        foreach ($files as [$spaceId, $id]) {
            @unlink($this->files->path($spaceId, $id));
        }

        return $done;
    }

    /**
     * Marks a space as encrypted, or not. Only for its owner, while their account isn't off when marking, and only
     * for a space they alone are a member of.
     *
     * @return bool false when that isn't so
     */
    public function mark(string $spaceId, int $userId, bool $encrypted): bool
    {
        return $this->locked($userId, function () use ($spaceId, $userId, $encrypted): bool {
            if (!in_array($spaceId, $this->ownSpaces($userId), true)) {
                return false;
            }
            if ($encrypted && !in_array($this->of($userId)['state'], [self::ENABLING, self::ON], true)) {
                return false;
            }
            $this->pdo->prepare('UPDATE spaces SET encrypted = ? WHERE id = ?')->execute([$encrypted ? 1 : 0, $spaceId]);

            return true;
        });
    }

    /** Whether the space is encrypted: no plaintext goes into it but under pages that say they're `plain`. */
    public function isEncrypted(string $spaceId): bool
    {
        $statement = $this->pdo->prepare('SELECT encrypted FROM spaces WHERE id = ?');
        $statement->execute([$spaceId]);

        return (int) $statement->fetchColumn() === 1;
    }

    /**
     * The spaces the account owns and alone is a member of.
     *
     * @return list<string>
     */
    public function ownSpaces(int $userId): array
    {
        $statement = $this->pdo->prepare(
            "SELECT m.space_id FROM space_members m WHERE m.user_id = ? AND m.role = 'owner'"
            . ' AND NOT EXISTS (SELECT 1 FROM space_members o WHERE o.space_id = m.space_id AND o.user_id <> m.user_id)'
            . ' ORDER BY m.space_id',
        );
        $statement->execute([$userId]);

        return self::column($statement);
    }

    /** @return list<string> the account's spaces that are encrypted */
    private function encryptedSpaces(int $userId): array
    {
        $statement = $this->pdo->prepare(
            "SELECT s.id FROM spaces s JOIN space_members m ON m.space_id = s.id AND m.user_id = ? AND m.role = 'owner' WHERE s.encrypted = 1 ORDER BY s.id",
        );
        $statement->execute([$userId]);

        return self::column($statement);
    }

    /** @return list<string> a statement's first column, of ids */
    private static function column(\PDOStatement $statement): array
    {
        $ids = [];
        foreach ($statement->fetchAll(\PDO::FETCH_COLUMN) as $id) {
            assert(is_string($id));
            $ids[] = $id;
        }

        return $ids;
    }

    /**
     * Runs `work` in a transaction that holds the user's row, so that two devices can't change the state at once.
     *
     * @template T
     *
     * @param callable(): T $work
     *
     * @return T
     */
    private function locked(int $userId, callable $work): mixed
    {
        $this->pdo->beginTransaction();
        try {
            $this->pdo->prepare('SELECT id FROM users WHERE id = ? FOR UPDATE')->execute([$userId]);
            $result = $work();
            $this->pdo->commit();
        } catch (\Throwable $exception) {
            $this->pdo->rollBack();

            throw $exception;
        }

        return $result;
    }
}
