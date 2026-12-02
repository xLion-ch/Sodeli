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
     * Of the space's changes, those to records of the link's pages (tree()) as the records are now: the pages, their
     * blocks, their databases' properties and views, deleted ones too, so that a device sees them go.
     *
     * @param array<string, true>                                                        $tree
     * @param list<array{id: string, record: string, type: string, set: object, hlc: string}> $changes
     *
     * @return list<array{id: string, record: string, type: string, set: object, hlc: string}>
     */
    public function changes(string $spaceId, array $tree, array $changes): array
    {
        $current = $this->current($spaceId, array_values(array_unique(array_column($changes, 'record'))));

        return array_values(array_filter(
            $changes,
            static fn(array $change): bool => isset($current[$change['record']])
                && self::inTree($tree, $change['record'], $current[$change['record']]['type'], $current[$change['record']]['fields']),
        ));
    }

    /**
     * Whether the page says it's `plain`: in an encrypted space, it and its subpages are in plaintext, as a link needs
     * them.
     */
    public function isPlain(string $spaceId, string $pageId): bool
    {
        $statement = $this->pdo->prepare("SELECT fields FROM records WHERE space_id = ? AND id = ? AND type = 'page'");
        $statement->execute([$spaceId, $pageId]);
        $json = $statement->fetchColumn();
        $fields = is_string($json) ? json_decode($json, true) : null;
        $plain = is_array($fields) ? ($fields['plain'] ?? null) : null;

        return $plain !== null && $plain !== false && $plain !== '' && $plain !== 0;
    }

    /**
     * Whether an editable link to `$pageId` may push these changes: to its pages, their blocks, and their databases'
     * properties and views, new ones too, as long as they stay within its pages. Not the link's page's place or its
     * deletion, nothing deleted for good, and nothing else of the space.
     *
     * @param array<string, true> $tree
     * @param list<Change>         $changes
     */
    public function allows(string $spaceId, string $pageId, array $tree, array $changes): bool
    {
        $current = $this->current($spaceId, array_values(array_unique(array_map(static fn(Change $change): string => $change->record, $changes))));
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
     * @return array<string, array{type: string, fields: object}>
     */
    private function current(string $spaceId, array $ids): array
    {
        $records = [];
        foreach (array_chunk($ids, self::CHUNK) as $chunk) {
            $statement = $this->pdo->prepare('SELECT id, type, fields FROM records WHERE space_id = ? AND id IN (' . implode(', ', array_fill(0, count($chunk), '?')) . ')');
            $statement->execute([$spaceId, ...$chunk]);
            foreach ($statement->fetchAll() as $row) {
                assert(is_array($row) && is_string($row['id']) && is_string($row['type']) && is_string($row['fields']));
                $records[$row['id']] = ['type' => $row['type'], 'fields' => self::decode($row['fields'])];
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
