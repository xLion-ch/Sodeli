<?php

declare(strict_types=1);

namespace Sodeli\Sync;

use Sodeli\VersionsConfig;

/**
 * Pages' versions: snapshots the devices made, stored once each however often they're sent, with who made them and on
 * which device, and pruned by the Retention rules whenever a page gets new ones.
 */
final readonly class Versions
{
    /** At most this many versions per push. */
    public const int PAGE = 50;

    /** A snapshot's JSON may be at most this long. */
    public const int MAX_BYTES = 4_000_000;

    public function __construct(
        private \PDO $pdo,
        private VersionsConfig $config,
    ) {}

    /**
     * Stores the versions the space doesn't have yet, then prunes their pages' versions.
     *
     * @param list<array{id: string, page: string, madeAt: int, snapshot: string}> $versions
     *
     * @return array{stored: int, pruned: list<string>} how many were new, and the snapshots of those pruned
     */
    public function push(string $spaceId, int $userId, int $deviceId, array $versions, int $now): array
    {
        $insert = $this->pdo->prepare(
            'INSERT IGNORE INTO versions (space_id, id, page_id, made_at, user_id, device_id, device_name, snapshot, created_at)'
            . ' VALUES (?, ?, ?, ?, ?, ?, (SELECT name FROM devices WHERE id = ?), ?, UTC_TIMESTAMP())',
        );
        $stored = 0;
        $pages = [];
        // A page deleted for good keeps no versions, not even those a device made before it heard.
        $purged = array_flip($this->purgedPages($spaceId, array_column($versions, 'page')));
        foreach ($versions as $version) {
            if (isset($purged[$version['page']])) {
                continue;
            }
            $insert->execute([$spaceId, $version['id'], $version['page'], $version['madeAt'], $userId, $deviceId, $deviceId, $version['snapshot']]);
            $stored += $insert->rowCount();
            $pages[$version['page']] = true;
        }
        $pruned = [];
        foreach (array_keys($pages) as $page) {
            array_push($pruned, ...$this->prune($spaceId, (string) $page, $now));
        }

        return ['stored' => $stored, 'pruned' => $pruned];
    }

    /**
     * Replaces the snapshots of versions the space has, as its owner's device rewrites them encrypted or in plaintext
     *. Who made them, and when, stay.
     *
     * @param list<array{id: string, page: string, madeAt: int, snapshot: string}> $versions
     *
     * @return array{stored: int, replaced: list<string>} how many it had, and their snapshots before
     */
    public function replace(string $spaceId, array $versions): array
    {
        $select = $this->pdo->prepare('SELECT snapshot FROM versions WHERE space_id = ? AND id = ? AND page_id = ?');
        $update = $this->pdo->prepare('UPDATE versions SET snapshot = ? WHERE space_id = ? AND id = ? AND page_id = ?');
        $stored = 0;
        $replaced = [];
        foreach ($versions as $version) {
            $select->execute([$spaceId, $version['id'], $version['page']]);
            $before = $select->fetchColumn();
            if (!is_string($before)) {
                continue;
            }
            $update->execute([$version['snapshot'], $spaceId, $version['id'], $version['page']]);
            $replaced[] = $before;
            $stored++;
        }

        return ['stored' => $stored, 'replaced' => $replaced];
    }

    /**
     * Deletes the versions of pages deleted for good.
     *
     * @param list<string> $pageIds
     *
     * @return list<string> the deleted versions' snapshots, for the file trash
     */
    public function deletePages(string $spaceId, array $pageIds): array
    {
        $snapshots = [];
        foreach (array_chunk(array_values(array_unique($pageIds)), 500) as $chunk) {
            $in = implode(',', array_fill(0, count($chunk), '?'));
            $select = $this->pdo->prepare("SELECT snapshot FROM versions WHERE space_id = ? AND page_id IN ({$in})");
            $select->execute([$spaceId, ...$chunk]);
            foreach ($select->fetchAll(\PDO::FETCH_COLUMN) as $snapshot) {
                if (is_string($snapshot)) {
                    $snapshots[] = $snapshot;
                }
            }
            $this->pdo->prepare("DELETE FROM versions WHERE space_id = ? AND page_id IN ({$in})")->execute([$spaceId, ...$chunk]);
        }

        return $snapshots;
    }

    /**
     * Those of the pages that are deleted for good: their records say `purged`.
     *
     * @param list<string> $pageIds
     *
     * @return list<string>
     */
    private function purgedPages(string $spaceId, array $pageIds): array
    {
        $purged = [];
        foreach (array_chunk(array_values(array_unique($pageIds)), 500) as $chunk) {
            $statement = $this->pdo->prepare(
                "SELECT id, fields FROM records WHERE space_id = ? AND type = 'page' AND id IN (" . implode(',', array_fill(0, count($chunk), '?')) . ')',
            );
            $statement->execute([$spaceId, ...$chunk]);
            foreach ($statement->fetchAll(\PDO::FETCH_ASSOC) as $row) {
                assert(is_array($row) && is_string($row['id']) && is_string($row['fields']));
                $fields = json_decode($row['fields'], true);
                if (is_array($fields) && ($fields['purged'] ?? false) === true) {
                    $purged[] = $row['id'];
                }
            }
        }

        return $purged;
    }

    /**
     * A page's versions, the newest first, without their snapshots.
     *
     * @return list<array{id: string, madeAt: int, author: ?string, device: ?string}>
     */
    public function forPage(string $spaceId, string $pageId): array
    {
        $statement = $this->pdo->prepare(
            'SELECT v.id, v.made_at, u.name AS author, v.device_name FROM versions v LEFT JOIN users u ON u.id = v.user_id'
            . ' WHERE v.space_id = ? AND v.page_id = ? ORDER BY v.made_at DESC, v.id DESC',
        );
        $statement->execute([$spaceId, $pageId]);
        $versions = [];
        foreach ($statement->fetchAll(\PDO::FETCH_ASSOC) as $row) {
            assert(is_array($row) && is_string($row['id']) && is_numeric($row['made_at']));
            $versions[] = [
                'id' => $row['id'],
                'madeAt' => (int) $row['made_at'],
                'author' => is_string($row['author']) ? $row['author'] : null,
                'device' => is_string($row['device_name']) ? $row['device_name'] : null,
            ];
        }

        return $versions;
    }

    /**
     * Every version of the space with its snapshot, by id after `$after`, for a backup: at most PAGE of them, and fewer
     * past MAX_BYTES. `next` is the id to go on after, null after the last page.
     *
     * @return array{versions: list<array{id: string, page: string, madeAt: int, author: ?string, device: ?string, snapshot: object}>, next: string|null}
     */
    public function all(string $spaceId, string $after): array
    {
        $statement = $this->pdo->prepare(
            'SELECT v.id, v.page_id, v.made_at, u.name AS author, v.device_name, v.snapshot FROM versions v'
            . ' LEFT JOIN users u ON u.id = v.user_id WHERE v.space_id = ? AND v.id > ? ORDER BY v.id LIMIT ' . (self::PAGE + 1),
        );
        $statement->execute([$spaceId, $after]);
        $versions = [];
        $bytes = 0;
        $next = null;
        foreach ($statement->fetchAll(\PDO::FETCH_ASSOC) as $row) {
            assert(is_array($row) && is_string($row['id']) && is_string($row['page_id']) && is_numeric($row['made_at']) && is_string($row['snapshot']));
            if (count($versions) === self::PAGE || $bytes > self::MAX_BYTES) {
                $next = $versions[count($versions) - 1]['id'] ?? null;
                break;
            }
            $snapshot = json_decode($row['snapshot'], false, 512, JSON_THROW_ON_ERROR);
            $versions[] = [
                'id' => $row['id'],
                'page' => $row['page_id'],
                'madeAt' => (int) $row['made_at'],
                'author' => is_string($row['author']) ? $row['author'] : null,
                'device' => is_string($row['device_name']) ? $row['device_name'] : null,
                'snapshot' => is_object($snapshot) ? $snapshot : new \stdClass(),
            ];
            $bytes += strlen($row['snapshot']);
        }

        return ['versions' => $versions, 'next' => $next];
    }

    /**
     * One version with its snapshot, as JSON text, or null if the space has none by that id.
     *
     * @return array{id: string, page: string, madeAt: int, author: ?string, device: ?string, snapshot: string}|null
     */
    public function get(string $spaceId, string $id): ?array
    {
        $statement = $this->pdo->prepare(
            'SELECT v.id, v.page_id, v.made_at, u.name AS author, v.device_name, v.snapshot FROM versions v'
            . ' LEFT JOIN users u ON u.id = v.user_id WHERE v.space_id = ? AND v.id = ?',
        );
        $statement->execute([$spaceId, $id]);
        $row = $statement->fetch(\PDO::FETCH_ASSOC);
        if (!is_array($row)) {
            return null;
        }
        assert(is_string($row['id']) && is_string($row['page_id']) && is_numeric($row['made_at']) && is_string($row['snapshot']));

        return [
            'id' => $row['id'],
            'page' => $row['page_id'],
            'madeAt' => (int) $row['made_at'],
            'author' => is_string($row['author']) ? $row['author'] : null,
            'device' => is_string($row['device_name']) ? $row['device_name'] : null,
            'snapshot' => $row['snapshot'],
        ];
    }

    /** @return list<string> the snapshots of the versions pruned */
    private function prune(string $spaceId, string $pageId, int $now): array
    {
        $statement = $this->pdo->prepare('SELECT id, made_at FROM versions WHERE space_id = ? AND page_id = ?');
        $statement->execute([$spaceId, $pageId]);
        $versions = [];
        foreach ($statement->fetchAll(\PDO::FETCH_ASSOC) as $row) {
            assert(is_array($row) && is_string($row['id']) && is_numeric($row['made_at']));
            $versions[] = ['id' => $row['id'], 'madeAt' => (int) $row['made_at']];
        }
        $snapshot = $this->pdo->prepare('SELECT snapshot FROM versions WHERE space_id = ? AND id = ?');
        $delete = $this->pdo->prepare('DELETE FROM versions WHERE space_id = ? AND id = ?');
        $pruned = [];
        foreach (Retention::prune($versions, $now, $this->config) as $id) {
            $snapshot->execute([$spaceId, $id]);
            $pruned[] = (string) $snapshot->fetchColumn();
            $delete->execute([$spaceId, $id]);
        }

        return $pruned;
    }
}
