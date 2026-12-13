<?php

declare(strict_types=1);

namespace Sodeli\Sync;

/**
 * What a link shows: a page and its subpages (a database's rows among them), as the server's records have them now,
 * with what belongs to them: their blocks, and their databases' properties and views. Nothing in the trash, and
 * nothing else of the space. An editable link's pushes stay within the same (allows()), and it pulls the changes to
 * those records (changes()).
 */
final readonly class SharedPages
{
    private const int CHUNK = 500;

    public function __construct(private \PDO $pdo) {}

    /**
     * The records the link to `$pageId` shows, or null when there's no such page, or it's in the trash (itself, or with
     * a page above it).
     *
     * @return list<array{id: string, type: string, fields: object, stamps: object}>|null
     */
    public function records(string $spaceId, string $pageId): ?array
    {
        $pages = $this->pages($spaceId);
        for ($id = $pageId, $seen = []; $id !== null; $id = $pages[$id]['parent']) {
            if (!isset($pages[$id]) || $pages[$id]['deleted'] || isset($seen[$id])) {
                return null;
            }
            $seen[$id] = true;
        }

        $shown = [$pageId];
        $children = [];
        foreach ($pages as $id => $page) {
            if ($page['parent'] !== null && !$page['deleted']) {
                $children[$page['parent']][] = (string) $id;
            }
        }
        for ($index = 0; $index < count($shown); $index++) {
            array_push($shown, ...($children[$shown[$index]] ?? []));
        }

        $records = [];
        foreach (array_chunk($shown, self::CHUNK) as $chunk) {
            $in = implode(', ', array_fill(0, count($chunk), '?'));
            $statement = $this->pdo->prepare(
                "SELECT id, type, fields, stamps FROM records WHERE space_id = ? AND (type = 'page' AND id IN ({$in})"
                . " OR type = 'block' AND JSON_UNQUOTE(JSON_EXTRACT(fields, '$.page')) IN ({$in})"
                . " OR type IN ('property', 'view') AND JSON_UNQUOTE(JSON_EXTRACT(fields, '$.database')) IN ({$in}))",
            );
            $statement->execute([$spaceId, ...$chunk, ...$chunk, ...$chunk]);
            foreach ($statement->fetchAll() as $row) {
                assert(is_array($row) && is_string($row['id']) && is_string($row['type']) && is_string($row['fields']) && is_string($row['stamps']));
                $fields = self::decode($row['fields']);
                if (($fields->deleted ?? false) === true) {
                    continue;
                }
                $records[] = ['id' => $row['id'], 'type' => $row['type'], 'fields' => $fields, 'stamps' => self::decode($row['stamps'])];
            }
        }

        return $records;
    }

    /**
     * The link's pages: its page and every page under it, those in the trash too, as their ids' keys; null when the
     * link's page is gone or in the trash.
     *
     * @return array<string, true>|null
     */
    public function tree(string $spaceId, string $pageId): ?array
    {
        $pages = $this->pages($spaceId);
        for ($id = $pageId, $seen = []; $id !== null; $id = $pages[$id]['parent']) {
            if (!isset($pages[$id]) || $pages[$id]['deleted'] || isset($seen[$id])) {
                return null;
            }
            $seen[$id] = true;
        }
        $children = [];
        foreach ($pages as $id => $page) {
            if ($page['parent'] !== null) {
                $children[$page['parent']][] = (string) $id;
            }
        }
        $tree = [$pageId => true];
        for ($queue = [$pageId]; $queue !== [];) {
            foreach ($children[array_shift($queue)] ?? [] as $child) {
                if (!isset($tree[$child])) {
                    $tree[$child] = true;
                    $queue[] = $child;
                }
            }
        }

        return $tree;
    }

    /**
     * What a link pulls for a page of the space's changes: for each record of the link's pages (tree()) that they
     * changed, the record as it is now, a change per stamp of its fields, deleted ones too, so that a device sees them
     * go. Never the changes themselves, which would show whoever has the link what the pages said before: text since
     * rewritten or deleted, and what blocks moved in from other pages held. A deleted record shows only that it is.
     * Each field keeps its stamp, so a device merges them as it would the changes.
     *
     * @param array<string, true>                                                        $tree
     * @param list<array{id: string, record: string, type: string, set: object, hlc: string}> $changes
     *
     * @return list<array{id: string, record: string, type: string, set: object, hlc: string}>
     */
    public function changes(string $spaceId, array $tree, array $changes): array
    {
        $latest = [];
        foreach ($changes as $change) {
            $latest[$change['record']] = $change;
        }
        $current = $this->current($spaceId, array_map(strval(...), array_keys($latest)));
        $shown = [];
        foreach ($latest as $id => $change) {
            $record = $current[$id] ?? null;
            if ($record === null || !self::inTree($tree, (string) $id, $record['type'], $record['fields'])) {
                continue;
            }
            $fields = get_object_vars($record['fields']);
            if (($fields['deleted'] ?? false) === true) {
                $fields = array_intersect_key($fields, ['deleted' => true, 'purged' => true]);
            }
            $groups = [];
            foreach ($fields as $field => $value) {
                $stamp = $record['stamps']->{$field} ?? null;
                $groups[is_string($stamp) ? $stamp : $change['hlc']][$field] = $value;
            }
            ksort($groups, SORT_STRING);
            foreach ($groups as $hlc => $set) {
                $hlc = (string) $hlc;
                $shown[] = ['id' => $change['id'], 'record' => (string) $id, 'type' => $record['type'], 'set' => (object) $set, 'hlc' => $hlc];
            }
        }

        return $shown;
    }

    /**
     * Whether an editable link to `$pageId` may push these changes: to its pages, their blocks, and their databases'
     * properties and views, new ones too, as long as they stay within its pages. Not the link's page's place or its
     * deletion, nothing deleted for good, and nothing else of the space. Files only those its pages use already (or
     * used, in what's in the trash): a link uploads none, and a file it named would be its to fetch (SharedAction).
     *
     * @param array<string, true> $tree
     * @param list<Change>         $changes
     */
    public function allows(string $spaceId, string $pageId, array $tree, array $changes): bool
    {
        $current = $this->current($spaceId, array_values(array_unique(array_map(static fn(Change $change): string => $change->record, $changes))));
        $named = array_merge(...array_map(static fn(Change $change): array => self::fileIds((object) $change->set), $changes));
        if ($named !== [] && array_diff($named, $this->usedFiles($spaceId, $tree)) !== []) {
            return false;
        }
        // Each record's type and owner as the push goes: its page's parent, its block's page, its database.
        $known = [];
        foreach ($current as $id => $record) {
            $known[$id] = ['type' => $record['type'], 'owner' => self::ownerOf((string) $id, $record['type'], $record['fields'])];
        }
        foreach ($changes as $change) {
            $existing = $known[$change->record] ?? null;
            if ($existing !== null && $existing['type'] !== $change->type) {
                return false;
            }
            $field = match ($change->type) {
                'page' => 'parent',
                'block' => 'page',
                'property', 'view' => 'database',
                default => null,
            };
            if ($field === null || array_key_exists('purged', $change->set)) {
                return false;
            }
            if ($change->type === 'page' && $change->record === $pageId) {
                // The link's page itself: its content, not its place, nor into the trash.
                foreach (['parent', 'position', 'deleted'] as $placed) {
                    if (array_key_exists($placed, $change->set)) {
                        return false;
                    }
                }
                continue;
            }
            // Where it is now (a page by itself), and where it goes: both the link's.
            $here = $change->type === 'page' ? $change->record : ($existing['owner'] ?? null);
            if ($existing !== null && ($here === null || !isset($tree[$here]))) {
                return false;
            }
            $owner = $existing['owner'] ?? null;
            if ($existing === null || array_key_exists($field, $change->set)) {
                $owner = $change->set[$field] ?? null;
                if (!is_string($owner) || !isset($tree[$owner])) {
                    return false;
                }
            }
            $known[$change->record] = ['type' => $change->type, 'owner' => $owner];
            if ($change->type === 'page') {
                $tree[$change->record] = true;
            }
        }

        return true;
    }

    /**
     * The files the records of the link's pages name, those in the trash too.
     *
     * @param array<string, true> $tree
     *
     * @return list<string>
     */
    private function usedFiles(string $spaceId, array $tree): array
    {
        $files = [];
        foreach (array_chunk(array_map(strval(...), array_keys($tree)), self::CHUNK) as $chunk) {
            $in = implode(', ', array_fill(0, count($chunk), '?'));
            $statement = $this->pdo->prepare(
                "SELECT fields FROM records WHERE space_id = ? AND (type = 'page' AND id IN ({$in})"
                . " OR type = 'block' AND JSON_UNQUOTE(JSON_EXTRACT(fields, '$.page')) IN ({$in}))",
            );
            $statement->execute([$spaceId, ...$chunk, ...$chunk]);
            foreach ($statement->fetchAll(\PDO::FETCH_COLUMN) as $fields) {
                if (is_string($fields)) {
                    array_push($files, ...self::fileIds(self::decode($fields)));
                }
            }
        }

        return array_values(array_unique($files));
    }

    /**
     * The files fields name: by their URLs anywhere in them, and in `files`, the list of ids a device keeps.
     *
     * @return list<string>
     */
    private static function fileIds(object $fields): array
    {
        $ids = FileTrash::refs(json_encode($fields, JSON_THROW_ON_ERROR | JSON_UNESCAPED_SLASHES));
        foreach (is_array($fields->files ?? null) ? $fields->files : [] as $id) {
            if (is_string($id) && preg_match(Files::ID, $id) === 1) {
                $ids[] = $id;
            }
        }

        return array_values(array_unique($ids));
    }

    /**
     * Whether a record belongs to the link's pages: a page of them, or a block, property or view of one.
     *
     * @param array<string, true> $tree
     */
    private static function inTree(array $tree, string $id, string $type, object $fields): bool
    {
        $page = $type === 'page' ? $id : self::ownerOf($id, $type, $fields);

        return $page !== null && isset($tree[$page]);
    }

    /** What a record belongs to: a page's parent, a block's page, a property's or view's database. */
    private static function ownerOf(string $id, string $type, object $fields): ?string
    {
        $owner = match ($type) {
            'page' => $fields->parent ?? null,
            'block' => $fields->page ?? null,
            'property', 'view' => $fields->database ?? null,
            default => null,
        };

        return is_string($owner) ? $owner : null;
    }

    /**
     * The space's records with these ids, as they are now.
     *
     * @param list<string> $ids
     *
     * @return array<string, array{type: string, fields: object, stamps: object}>
     */
    private function current(string $spaceId, array $ids): array
    {
        $records = [];
        foreach (array_chunk($ids, self::CHUNK) as $chunk) {
            $statement = $this->pdo->prepare('SELECT id, type, fields, stamps FROM records WHERE space_id = ? AND id IN (' . implode(', ', array_fill(0, count($chunk), '?')) . ')');
            $statement->execute([$spaceId, ...$chunk]);
            foreach ($statement->fetchAll() as $row) {
                assert(is_array($row) && is_string($row['id']) && is_string($row['type']) && is_string($row['fields']) && is_string($row['stamps']));
                $records[$row['id']] = ['type' => $row['type'], 'fields' => self::decode($row['fields']), 'stamps' => self::decode($row['stamps'])];
            }
        }

        return $records;
    }

    /**
     * The files the records use: their blocks' and their rows' cells'.
     *
     * @param list<array{id: string, type: string, fields: object, stamps: object}> $records
     *
     * @return list<string>
     */
    public static function files(array $records): array
    {
        $files = [];
        foreach ($records as $record) {
            array_push($files, ...FileTrash::uses($record['type'], json_encode($record['fields'], JSON_THROW_ON_ERROR)));
        }

        return array_values(array_unique($files));
    }

    /** @return array<string, array{parent: string|null, deleted: bool}> the space's pages, by id */
    private function pages(string $spaceId): array
    {
        $statement = $this->pdo->prepare("SELECT id, fields FROM records WHERE space_id = ? AND type = 'page'");
        $statement->execute([$spaceId]);
        $pages = [];
        foreach ($statement->fetchAll() as $row) {
            assert(is_array($row) && is_string($row['id']) && is_string($row['fields']));
            $fields = self::decode($row['fields']);
            $parent = $fields->parent ?? null;
            $pages[$row['id']] = ['parent' => is_string($parent) ? $parent : null, 'deleted' => ($fields->deleted ?? false) === true];
        }

        return $pages;
    }

    private static function decode(string $json): object
    {
        $value = json_decode($json, false, 512, JSON_THROW_ON_ERROR);

        return is_object($value) ? $value : new \stdClass();
    }
}
