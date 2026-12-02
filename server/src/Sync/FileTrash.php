<?php

declare(strict_types=1);

namespace Sodeli\Sync;

use Sodeli\Account\Tokens;
use Sodeli\FilesConfig;

/**
 * The file trash. A file is used while a block that isn't deleted refers to it, or a database row's cell (pages in the
 * page trash too, which may come back), or a kept version's blocks or cells. Pages' covers, which the app no longer
 * shows, don't count (migration 0017 put the images only they used into the trash). One that nothing uses any more goes into the trash, comes
 * out again when something uses it again (an undo, a version restored, another device's edit), and is deleted for good
 * after config.php's files.trash_days.
 *
 * A record names the files it uses in `files` too, a list of their ids, which the device writes on every record that
 * uses files: in an encrypted space it's all the server can read of them, as is a sealed version's.
 *
 * There's no cron: the server looks at the files a push may have changed the use of, as it takes it, and deletes the
 * files whose time is up whenever something is pushed.
 */
final readonly class FileTrash
{
    private const string REF = '/sodeli-file:([A-Za-z0-9_-]{22})/';

    public function __construct(
        private \PDO $pdo,
        private Files $files,
        private FilesConfig $config,
    ) {}

    /**
     * The files that JSON text refers to, such as a record's fields or a version's snapshot.
     *
     * @return list<string>
     */
    public static function refs(string $json): array
    {
        preg_match_all(self::REF, $json, $matches);

        return array_values(array_unique($matches[1]));
    }

    /**
     * The files each record uses, by its id, as the records are now (uses()).
     *
     * @param list<string> $recordIds
     *
     * @return array<string, list<string>>
     */
    public function recordRefs(string $spaceId, array $recordIds): array
    {
        $refs = [];
        foreach (array_chunk(array_values(array_unique($recordIds)), 500) as $chunk) {
            $statement = $this->pdo->prepare(
                'SELECT id, type, fields FROM records WHERE space_id = ? AND id IN (' . implode(',', array_fill(0, count($chunk), '?')) . ')',
            );
            $statement->execute([$spaceId, ...$chunk]);
            foreach ($statement->fetchAll(\PDO::FETCH_ASSOC) as $row) {
                assert(is_array($row) && is_string($row['id']) && is_string($row['type']) && is_string($row['fields']));
                $refs[$row['id']] = self::uses($row['type'], $row['fields']);
            }
        }

        return $refs;
    }

    /**
     * The files a record uses: a block's, unless it's deleted, and the files in a database row's cells (`v_` fields
     * that are lists of files, each `{url, name}`), in the page trash or not, and the ids it names in `files`. Not a
     * page's cover from before.
     *
     * @return list<string>
     */
    public static function uses(string $type, string $fields): array
    {
        $values = json_decode($fields, true);
        if (!is_array($values)) {
            return [];
        }
        $urls = match ($type) {
            'block' => ($values['deleted'] ?? false) === true ? [] : [is_array($values['props'] ?? null) ? ($values['props']['url'] ?? null) : null],
            'page' => self::cellFiles($values),
            default => [],
        };
        $ids = [];
        if (($type !== 'block' || ($values['deleted'] ?? false) !== true) && is_array($values['files'] ?? null)) {
            foreach ($values['files'] as $id) {
                if (is_string($id) && preg_match(Files::ID, $id) === 1) {
                    $ids[] = $id;
                }
            }
        }
        foreach ($urls as $url) {
            if (is_string($url) && preg_match('/^' . substr(self::REF, 1, -1) . '$/', $url, $match) === 1) {
                $ids[] = $match[1];
            }
        }

        return array_values(array_unique($ids));
    }

    /**
     * The files a version's snapshot uses: those its JSON names, but for its page's cover from before, or those a
     * sealed one lists in `files`.
     *
     * @return list<string>
     */
    public static function snapshotRefs(string $snapshot): array
    {
        $values = json_decode($snapshot, true);
        if (is_array($values) && isset($values['enc'])) {
            return array_values(array_unique(array_filter(
                is_array($values['files'] ?? null) ? $values['files'] : [],
                static fn(mixed $id): bool => is_string($id) && preg_match(Files::ID, $id) === 1,
            )));
        }
        if (is_array($values)) {
            unset($values['cover']);
            $snapshot = json_encode($values, JSON_THROW_ON_ERROR | JSON_UNESCAPED_SLASHES);
        }

        return self::refs($snapshot);
    }

    /**
     * The URLs in a row's cells that hold files.
     *
     * @param array<mixed> $values
     *
     * @return list<mixed>
     */
    private static function cellFiles(array $values): array
    {
        $urls = [];
        foreach ($values as $field => $value) {
            if (!is_string($field) || !str_starts_with($field, 'v_') || !is_array($value) || !array_is_list($value)) {
                continue;
            }
            foreach ($value as $file) {
                if (is_array($file) && isset($file['url'])) {
                    $urls[] = $file['url'];
                }
            }
        }

        return $urls;
    }

    /**
     * Takes in what a push of changes did to the records' files: those the records no longer refer to go into the
     * trash if nothing else uses them, and those they refer to now come out of it.
     *
     * @param array<string, list<string>> $before the changed records' files before the push
     * @param array<string, list<string>> $after  and after it
     */
    public function recordsChanged(string $spaceId, array $before, array $after): void
    {
        $gone = [];
        $used = [];
        foreach ($before as $record => $refs) {
            array_push($gone, ...array_diff($refs, $after[$record] ?? []));
        }
        foreach ($after as $refs) {
            array_push($used, ...$refs);
        }
        $this->restore($spaceId, $used);
        $this->check($spaceId, array_diff($gone, $used));
    }

    /**
     * Takes in what an upload of versions did: the files the new ones name come out of the trash, and those only the
     * pruned ones named go into it. Each is looked at in full, since a new version may be pruned as it arrives.
     *
     * @param list<string> $added  the new versions' snapshots
     * @param list<string> $pruned the pruned ones'
     */
    public function versionsChanged(string $spaceId, array $added, array $pruned): void
    {
        $this->check($spaceId, array_merge(...array_map(self::snapshotRefs(...), [...$added, ...$pruned, ''])));
    }

    /** Puts a file just uploaded into the trash if nothing uses it: its block went before it arrived. */
    public function uploaded(string $spaceId, string $id): void
    {
        $this->check($spaceId, [$id]);
    }

    /**
     * The files in the trash of the spaces the user is a member of, the latest first: when each went into it and will
     * be deleted, and the record that last held it (a block, or a page: a row's cell, or a cover from before), if the
     * log still knows it.
     *
     * @return list<array{space: string, id: string, name: string, type: string, size: int, trashedAt: string, deletesAt: string, record: ?string, recordType: ?string}>
     */
    public function listForUser(int $userId): array
    {
        $statement = $this->pdo->prepare(
            'SELECT f.space_id, f.id, f.name, f.type, f.size, f.trashed_at, f.trashed_at + INTERVAL ? DAY AS deletes_at,'
            . ' f.last_record_id, f.last_record_type FROM files f'
            . ' JOIN space_members m ON m.space_id = f.space_id AND m.user_id = ?'
            . ' WHERE f.trashed_at IS NOT NULL ORDER BY f.trashed_at DESC, f.id',
        );
        $statement->execute([$this->config->trashDays, $userId]);
        $files = [];
        foreach ($statement->fetchAll(\PDO::FETCH_ASSOC) as $row) {
            assert(is_array($row) && is_string($row['space_id']) && is_string($row['id']) && is_string($row['name']) && is_string($row['type'])
                && is_numeric($row['size']) && is_string($row['trashed_at']) && is_string($row['deletes_at']));
            $files[] = [
                'space' => $row['space_id'],
                'id' => $row['id'],
                'name' => $row['name'],
                'type' => $row['type'],
                'size' => (int) $row['size'],
                'trashedAt' => Tokens::isoTime($row['trashed_at']),
                'deletesAt' => Tokens::isoTime($row['deletes_at']),
                'record' => is_string($row['last_record_id']) ? $row['last_record_id'] : null,
                'recordType' => is_string($row['last_record_type']) ? $row['last_record_type'] : null,
            ];
        }

        return $files;
    }

    /**
     * Deletes a file in the trash now, its contents and what's known of it.
     *
     * @return bool|null whether it was deleted; null when it isn't in the trash (in use), false when there's no such file
     */
    public function delete(string $spaceId, string $id): ?bool
    {
        if ($this->files->find($spaceId, $id) === null) {
            return false;
        }
        $delete = $this->pdo->prepare('DELETE FROM files WHERE space_id = ? AND id = ? AND trashed_at IS NOT NULL');
        $delete->execute([$spaceId, $id]);
        if ($delete->rowCount() !== 1) {
            return null;
        }
        @unlink($this->files->path($spaceId, $id));

        return true;
    }

    /** Whether a block, a row's cell or a kept version uses the file. */
    public function isUsed(string $spaceId, string $id): bool
    {
        $like = self::like($id);
        $versions = $this->pdo->prepare('SELECT snapshot FROM versions WHERE space_id = ? AND snapshot LIKE ?');
        $versions->execute([$spaceId, $like]);
        while (($snapshot = $versions->fetchColumn()) !== false) {
            assert(is_string($snapshot));
            if (in_array($id, self::snapshotRefs($snapshot), true)) {
                $versions->closeCursor();

                return true;
            }
        }
        $records = $this->pdo->prepare('SELECT type, fields FROM records WHERE space_id = ? AND fields LIKE ?');
        $records->execute([$spaceId, $like]);
        foreach ($records->fetchAll(\PDO::FETCH_ASSOC) as $row) {
            assert(is_array($row) && is_string($row['type']) && is_string($row['fields']));
            if (in_array($id, self::uses($row['type'], $row['fields']), true)) {
                return true;
            }
        }

        return false;
    }

    /** Deletes the files that have been in the trash for files.trash_days, their contents and what's known of them. */
    public function purge(): int
    {
        $statement = $this->pdo->prepare('SELECT space_id, id FROM files WHERE trashed_at < UTC_TIMESTAMP() - INTERVAL ? DAY');
        $statement->execute([$this->config->trashDays]);
        $delete = $this->pdo->prepare('DELETE FROM files WHERE space_id = ? AND id = ? AND trashed_at IS NOT NULL');
        $purged = 0;
        foreach ($statement->fetchAll(\PDO::FETCH_ASSOC) as $row) {
            assert(is_array($row) && is_string($row['space_id']) && is_string($row['id']));
            $delete->execute([$row['space_id'], $row['id']]);
            if ($delete->rowCount() === 1) {
                @unlink($this->files->path($row['space_id'], $row['id']));
                $purged++;
            }
        }

        return $purged;
    }

    /** @param list<string> $ids files in use: out of the trash, if they're in it */
    private function restore(string $spaceId, array $ids): void
    {
        foreach (array_chunk(array_values(array_unique($ids)), 500) as $chunk) {
            $this->pdo->prepare(
                'UPDATE files SET trashed_at = NULL WHERE space_id = ? AND trashed_at IS NOT NULL AND id IN (' . implode(',', array_fill(0, count($chunk), '?')) . ')',
            )->execute([$spaceId, ...$chunk]);
        }
    }

    /**
     * @param array<string> $ids files that may no longer be used: into the trash, if nothing uses them, with the record
     *                          that last set them, from the log
     */
    private function check(string $spaceId, array $ids): void
    {
        $trash = $this->pdo->prepare(
            'UPDATE files SET trashed_at = UTC_TIMESTAMP(), last_record_id = ?, last_record_type = ? WHERE space_id = ? AND id = ? AND trashed_at IS NULL',
        );
        $restore = $this->pdo->prepare('UPDATE files SET trashed_at = NULL WHERE space_id = ? AND id = ?');
        $last = $this->pdo->prepare(
            "SELECT record_id, record_type FROM changes WHERE space_id = ? AND record_type IN ('block', 'page') AND fields LIKE ? ORDER BY seq DESC LIMIT 1",
        );
        foreach (array_unique($ids) as $id) {
            $file = $this->files->find($spaceId, $id);
            if ($file === null) {
                continue;
            }
            if ($this->isUsed($spaceId, $id)) {
                $restore->execute([$spaceId, $id]);
                continue;
            }
            $last->execute([$spaceId, self::like($id)]);
            $record = $last->fetch(\PDO::FETCH_ASSOC);
            $trash->execute([
                is_array($record) && is_string($record['record_id']) ? $record['record_id'] : null,
                is_array($record) && is_string($record['record_type']) ? $record['record_type'] : null,
                $spaceId,
                $id,
            ]);
        }
    }

    /** A LIKE pattern for JSON text that holds the file's id: in its URL, or in a list of `files`. */
    private static function like(string $id): string
    {
        return '%' . str_replace(['\\', '%', '_'], ['\\\\', '\%', '\_'], $id) . '%';
    }
}
