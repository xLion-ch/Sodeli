<?php

declare(strict_types=1);

namespace Sodeli\Sync;

/**
 * A space's operation log and its records' current state. Pushing stores each change once, however often it's sent,
 * numbers it, and merges it into its record. Pulling answers the changes after a cursor, in order, in pages.
 *
 * A push holds its space's row locked until it commits, so a space's changes commit in the order of their numbers, and
 * a device that pulled up to N never misses one numbered below N later.
 */
final readonly class Changes
{
    /** At most this many changes per push and per page of a pull. */
    public const int PAGE = 500;

    /** A page of a pull stops after the change that takes its fields past this many bytes. */
    public const int PAGE_BYTES = 1_000_000;

    public function __construct(private \PDO $pdo) {}

    /**
     * Stores the changes the space doesn't have yet. The space must exist. `$deviceId` is null for changes made
     * through an editable link, which no device of the user made.
     *
     * @param list<Change> $changes
     *
     * @return int how many were new
     */
    public function push(string $spaceId, int $userId, ?int $deviceId, array $changes): int
    {
        $this->pdo->beginTransaction();
        try {
            $this->pdo->prepare('SELECT id FROM spaces WHERE id = ? FOR UPDATE')->execute([$spaceId]);
            $known = $this->known($spaceId, array_map(static fn(Change $change): string => $change->id, $changes));
            $insert = $this->pdo->prepare(
                'INSERT INTO changes (space_id, change_id, record_id, record_type, hlc, fields, user_id, device_id, created_at)'
                . ' VALUES (?, ?, ?, ?, ?, ?, ?, ?, UTC_TIMESTAMP())',
            );
            $new = 0;
            foreach ($changes as $change) {
                if (isset($known[$change->id])) {
                    continue;
                }
                $known[$change->id] = true;
                $insert->execute([$spaceId, $change->id, $change->record, $change->type, $change->hlc, self::encode($change->set), $userId, $deviceId]);
                $this->merge($spaceId, $change, (int) $this->pdo->lastInsertId());
                $new++;
            }
            $this->pdo->commit();

            return $new;
        } catch (\Throwable $exception) {
            $this->pdo->rollBack();

            throw $exception;
        }
    }

    /**
     * The changes after the cursor, oldest first: at most PAGE of them, and fewer when their fields grow past
     * PAGE_BYTES. `cursor` is the last one's number, to pull from next, and `more` whether more wait. `reset` when
     * changes after the cursor were compacted away (compact()): the device starts over from the records.
     *
     * @return array{changes: list<array{id: string, record: string, type: string, set: object, hlc: string}>, cursor: int, more: bool, reset?: true}
     */
    public function since(string $spaceId, int $after, int $limit = self::PAGE): array
    {
        if ($after < $this->compacted($spaceId)) {
            return ['changes' => [], 'cursor' => $after, 'more' => false, 'reset' => true];
        }
        $statement = $this->pdo->prepare(
            'SELECT seq, change_id, record_id, record_type, hlc, fields FROM changes WHERE space_id = ? AND seq > ? ORDER BY seq LIMIT ' . ($limit + 1),
        );
        $statement->execute([$spaceId, $after]);
        $rows = $statement->fetchAll();
        $changes = [];
        $cursor = $after;
        $bytes = 0;
        $more = false;
        foreach ($rows as $row) {
            assert(is_array($row) && is_numeric($row['seq']) && is_string($row['change_id']) && is_string($row['record_id']) && is_string($row['record_type']) && is_string($row['hlc']) && is_string($row['fields']));
            if (count($changes) === $limit || $bytes > self::PAGE_BYTES) {
                $more = true;
                break;
            }
            $changes[] = ['id' => $row['change_id'], 'record' => $row['record_id'], 'type' => $row['record_type'], 'set' => self::decode($row['fields']), 'hlc' => $row['hlc']];
            $cursor = (int) $row['seq'];
            $bytes += strlen($row['fields']);
        }

        return ['changes' => $changes, 'cursor' => $cursor, 'more' => $more];
    }

    /** The number of the space's latest change, or of the last it compacted away; 0 before its first. */
    public function cursor(string $spaceId): int
    {
        $statement = $this->pdo->prepare('SELECT COALESCE(MAX(seq), 0) FROM changes WHERE space_id = ?');
        $statement->execute([$spaceId]);

        return max((int) $statement->fetchColumn(), $this->compacted($spaceId));
    }

    /**
     * Deletes the space's changes, keeping its records as they are: once a device rewrote them encrypted, the server
     * keeps nothing of what they were. A device that pulled less than the latest is told to start over from the
     * records (since()), as is an editable link.
     *
     * @return int the last change deleted, from which on pulls go on
     */
    public function compact(string $spaceId): int
    {
        $this->pdo->beginTransaction();
        try {
            $this->pdo->prepare('SELECT id FROM spaces WHERE id = ? FOR UPDATE')->execute([$spaceId]);
            $latest = $this->cursor($spaceId);
            $this->pdo->prepare('DELETE FROM changes WHERE space_id = ? AND seq <= ?')->execute([$spaceId, $latest]);
            $this->pdo->prepare('UPDATE spaces SET compacted_seq = ? WHERE id = ?')->execute([$latest, $spaceId]);
            $this->pdo->commit();

            return $latest;
        } catch (\Throwable $exception) {
            $this->pdo->rollBack();

            throw $exception;
        }
    }

    /** The last change compact() deleted: pulls from before it start over. */
    private function compacted(string $spaceId): int
    {
        $statement = $this->pdo->prepare('SELECT compacted_seq FROM spaces WHERE id = ?');
        $statement->execute([$spaceId]);

        return (int) $statement->fetchColumn();
    }

    /**
     * The space's records as they are now, with their fields' stamps, by id after `$after`: at most PAGE of them, and
     * fewer past PAGE_BYTES. `next` is the id to go on after, null after the last page.
     *
     * @return array{records: list<array{id: string, type: string, fields: object, stamps: object}>, next: string|null}
     */
    public function records(string $spaceId, string $after, int $limit = self::PAGE): array
    {
        $statement = $this->pdo->prepare(
            'SELECT id, type, fields, stamps FROM records WHERE space_id = ? AND id > ? ORDER BY id LIMIT ' . ($limit + 1),
        );
        $statement->execute([$spaceId, $after]);
        $records = [];
        $bytes = 0;
        $next = null;
        foreach ($statement->fetchAll() as $row) {
            assert(is_array($row) && is_string($row['id']) && is_string($row['type']) && is_string($row['fields']) && is_string($row['stamps']));
            if (count($records) === $limit || $bytes > self::PAGE_BYTES) {
                $next = $records[count($records) - 1]['id'] ?? null;
                break;
            }
            $records[] = ['id' => $row['id'], 'type' => $row['type'], 'fields' => self::decode($row['fields']), 'stamps' => self::decode($row['stamps'])];
            $bytes += strlen($row['fields']) + strlen($row['stamps']);
        }

        return ['records' => $records, 'next' => $next];
    }

    /**
     * @param list<string> $ids
     *
     * @return array<string, true> those of the ids the space has already
     */
    private function known(string $spaceId, array $ids): array
    {
        if ($ids === []) {
            return [];
        }
        $statement = $this->pdo->prepare(
            'SELECT change_id FROM changes WHERE space_id = ? AND change_id IN (' . implode(', ', array_fill(0, count($ids), '?')) . ')',
        );
        $statement->execute([$spaceId, ...$ids]);
        $known = [];
        foreach ($statement->fetchAll(\PDO::FETCH_COLUMN) as $id) {
            assert(is_string($id));
            $known[$id] = true;
        }

        return $known;
    }

    /** Merges the change into its record: per field, the latest stamp wins. A record keeps the type it was made with. */
    private function merge(string $spaceId, Change $change, int $seq): void
    {
        $statement = $this->pdo->prepare('SELECT fields, stamps FROM records WHERE space_id = ? AND id = ?');
        $statement->execute([$spaceId, $change->record]);
        $row = $statement->fetch();
        if (!is_array($row)) {
            $stamps = array_fill_keys(array_keys($change->set), $change->hlc);
            $this->pdo
                ->prepare('INSERT INTO records (space_id, id, type, fields, stamps, updated_seq) VALUES (?, ?, ?, ?, ?, ?)')
                ->execute([$spaceId, $change->record, $change->type, self::encode($change->set), self::encode($stamps), $seq]);

            return;
        }
        assert(is_string($row['fields']) && is_string($row['stamps']));
        $fields = self::properties(self::decode($row['fields']));
        $stamps = self::properties(self::decode($row['stamps']));
        $changed = false;
        foreach ($change->set as $field => $value) {
            $stamp = $stamps[$field] ?? null;
            if (is_string($stamp) && strcmp($stamp, $change->hlc) >= 0) {
                continue;
            }
            $fields[$field] = $value;
            $stamps[$field] = $change->hlc;
            $changed = true;
        }
        if ($changed) {
            $this->pdo
                ->prepare('UPDATE records SET fields = ?, stamps = ?, updated_seq = ? WHERE space_id = ? AND id = ?')
                ->execute([self::encode($fields), self::encode($stamps), $seq, $spaceId, $change->record]);
        }
    }

    /** @param array<string, mixed> $object */
    private static function encode(array $object): string
    {
        return json_encode((object) $object, JSON_THROW_ON_ERROR | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_PRESERVE_ZERO_FRACTION);
    }

    /** @return array<string, mixed> */
    private static function properties(object $object): array
    {
        $properties = [];
        foreach (get_object_vars($object) as $name => $value) {
            if (is_string($name)) {
                $properties[$name] = $value;
            }
        }

        return $properties;
    }

    private static function decode(string $json): object
    {
        $value = json_decode($json, false, 512, JSON_THROW_ON_ERROR);

        return is_object($value) ? $value : new \stdClass();
    }
}
