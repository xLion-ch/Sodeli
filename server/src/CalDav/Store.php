<?php

declare(strict_types=1);

namespace Sodeli\CalDav;

use Sodeli\Sync\Changes;
use Sodeli\Sync\Encryption;
use Sodeli\Sync\Role;
use Sodeli\Sync\Spaces;

/**
 * What CalDAV reads of the account's spaces: their calendars, with the account's role in each, and the records a
 * calendar's events come from, read once per request. A calendar counts while its database exists outside the trash
 * (with its ancestors), whatever its own record says of a database that's gone.
 *
 * @phpstan-type StoredRecord array{id: string, type: string, fields: array<string, mixed>, stamps: array<string, mixed>}
 */
final class Store
{
    /** Marks a page whose fields were sealed: a row that isn't served (Database). */
    public const string SEALED = '_sealed';

    /** @var array<string, list<StoredRecord>> by space */
    private array $records = [];

    /** @var array<string, array<string, array<string, list<array{id: string, fields: array<string, mixed>}>>>> by space, database and page */
    private array $blocks = [];

    public function __construct(
        private readonly \PDO $pdo,
        private readonly Spaces $spaces,
        private readonly Changes $changes,
    ) {}

    /**
     * The account's calendars, by space (the personal one first) and in their order within it.
     *
     * @return list<array{calendar: Calendar, role: Role}>
     */
    public function calendars(int $userId): array
    {
        $calendars = [];
        foreach ($this->spaces->listForUser($userId) as $space) {
            $found = [];
            foreach ($this->records($space['id']) as $record) {
                if ($record['type'] !== 'calendar') {
                    continue;
                }
                $calendar = Calendar::fromFields($space['id'], $record['id'], $record['fields']);
                if ($calendar !== null && $this->database($calendar) !== null) {
                    $found[] = $calendar;
                }
            }
            usort($found, static fn(Calendar $a, Calendar $b): int => strcmp($a->position, $b->position) ?: strcmp($a->id, $b->id));
            foreach ($found as $calendar) {
                $calendars[] = ['calendar' => $calendar, 'role' => Role::from($space['role'])];
            }
        }

        return $calendars;
    }

    /**
     * One of the account's calendars, by its key ("<space>.<id>"), with the account's role in its space.
     *
     * @return array{calendar: Calendar, role: Role}|null
     */
    public function calendar(int $userId, string $key): ?array
    {
        if (preg_match('/^([A-Za-z0-9_-]{22})\.([A-Za-z0-9_-]{1,64})$/', $key, $match) !== 1) {
            return null;
        }
        $role = $this->spaces->role($match[1], $userId);
        if ($role === null) {
            return null;
        }
        foreach ($this->records($match[1]) as $record) {
            if ($record['type'] === 'calendar' && $record['id'] === $match[2]) {
                $calendar = Calendar::fromFields($match[1], $record['id'], $record['fields']);

                return $calendar !== null && $this->database($calendar) !== null ? ['calendar' => $calendar, 'role' => $role] : null;
            }
        }

        return null;
    }

    /** The calendar's database, or null when it's gone or in the trash. */
    public function database(Calendar $calendar): ?Database
    {
        $records = $this->records($calendar->space);
        if ($this->trashed($records, $calendar->database)) {
            return null;
        }

        return Database::fromRecords($calendar->database, $records);
    }

    /**
     * A record of the space as it is now, or null.
     *
     * @return StoredRecord|null
     */
    public function record(string $spaceId, string $id): ?array
    {
        foreach ($this->records($spaceId) as $record) {
            if ($record['id'] === $id) {
                return $record;
            }
        }

        return null;
    }

    /** A calendar's CTag, which changes with anything in its space: the space's cursor. */
    public function ctag(Calendar $calendar): string
    {
        return (string) $this->changes->cursor($calendar->space);
    }

    /**
     * The blocks of a database's rows' pages, deleted ones included, by page.
     *
     * @return array<string, list<array{id: string, fields: array<string, mixed>}>>
     */
    public function blocks(Calendar $calendar, Database $database): array
    {
        $key = $calendar->space;
        if (!isset($this->blocks[$key][$database->id])) {
            /** @var array<string, list<array{id: string, fields: array<string, mixed>}>> $pages */
            $pages = [];
            $rows = array_map(static fn(Row $row): string => $row->id, $database->rows);
            foreach (array_chunk($rows, 500) as $chunk) {
                $statement = $this->pdo->prepare(
                    "SELECT id, fields FROM records WHERE space_id = ? AND type = 'block'"
                    . " AND JSON_UNQUOTE(JSON_EXTRACT(fields, '$.page')) IN (" . implode(', ', array_fill(0, count($chunk), '?')) . ') ORDER BY id',
                );
                $statement->execute([$calendar->space, ...$chunk]);
                foreach ($statement->fetchAll() as $row) {
                    assert(is_array($row) && is_string($row['id']) && is_string($row['fields']));
                    $fields = json_decode($row['fields'], true);
                    $page = is_array($fields) ? ($fields['page'] ?? null) : null;
                    if (is_array($fields) && is_string($page)) {
                        /** @var array<string, mixed> $fields */
                        $list = $pages[$page] ?? [];
                        $list[] = ['id' => $row['id'], 'fields' => $fields];
                        $pages[$page] = $list;
                    }
                }
            }
            $this->blocks[$key][$database->id] = $pages;
        }

        return $this->blocks[$key][$database->id];
    }

    /** Forgets what was read, after writing. */
    public function forget(string $spaceId): void
    {
        unset($this->records[$spaceId], $this->blocks[$spaceId]);
    }

    /**
     * The space's pages, properties and calendars, with their fields as arrays.
     *
     * @return list<StoredRecord>
     */
    public function records(string $spaceId): array
    {
        if (isset($this->records[$spaceId])) {
            return $this->records[$spaceId];
        }
        $statement = $this->pdo->prepare(
            "SELECT id, type, fields, stamps FROM records WHERE space_id = ? AND type IN ('page', 'property', 'calendar') ORDER BY id",
        );
        $statement->execute([$spaceId]);
        $records = [];
        foreach ($statement->fetchAll() as $row) {
            assert(is_array($row) && is_string($row['id']) && is_string($row['type']) && is_string($row['fields']) && is_string($row['stamps']));
            $fields = json_decode($row['fields'], true);
            $stamps = json_decode($row['stamps'], true);
            /** @var array<string, mixed> $fields */
            $fields = is_array($fields) ? $fields : [];
            /** @var array<string, mixed> $stamps */
            $stamps = is_array($stamps) ? $stamps : [];
            // An encrypted space's: its sealed fields are left out, and its properties and calendars,
            // which calendar apps couldn't read; a page keeps its place in the tree, marked, and isn't served as a row.
            $sealed = array_filter($fields, Encryption::isSealed(...));
            if ($sealed !== []) {
                if ($row['type'] !== 'page') {
                    continue;
                }
                $fields = array_diff_key($fields, $sealed) + [self::SEALED => true];
            }
            $records[] = ['id' => $row['id'], 'type' => $row['type'], 'fields' => $fields, 'stamps' => $stamps];
        }

        return $this->records[$spaceId] = $records;
    }

    /**
     * Whether a page is gone (deleted for good, or never synced) or in the trash, it or an ancestor.
     *
     * @param list<StoredRecord> $records
     */
    private function trashed(array $records, string $pageId): bool
    {
        $pages = [];
        foreach ($records as $record) {
            if ($record['type'] === 'page') {
                $pages[$record['id']] = $record['fields'];
            }
        }
        if (!isset($pages[$pageId])) {
            return true;
        }
        $seen = [];
        for ($current = $pageId; is_string($current) && isset($pages[$current]) && !isset($seen[$current]); $current = $pages[$current]['parent'] ?? null) {
            $seen[$current] = true;
            if (($pages[$current]['deleted'] ?? null) === true || ($pages[$current]['purged'] ?? null) === true) {
                return true;
            }
        }

        return false;
    }
}
