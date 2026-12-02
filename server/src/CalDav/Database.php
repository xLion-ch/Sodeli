<?php

declare(strict_types=1);

namespace Sodeli\CalDav;

/**
 * A database as its views and calendars see it, from its space's records, as loadDatabase() in app/src/store/
 * databases.ts makes it: its live properties and rows in their order, and the relations of other databases shown
 * here in reverse with, per row, the rows there that name it. Pages deleted for good (`purged`) don't count.
 */
final readonly class Database
{
    /** A reverse relation's column key: this and the relation's id, as columns.ts's REVERSE. */
    public const string REVERSE = 'r_';

    /**
     * @param list<Property>                          $properties   its own, live, in order
     * @param list<Property>                          $reverses     relations of databases shown here in reverse
     * @param list<Row>                               $rows         outside the trash, in order
     * @param array<string, array<string, list<string>>> $reverseCells per reverse relation, per row here, the rows there
     * @param array<string, string>                   $titles       the space's pages' titles, by id, for relations' and links'
     */
    public function __construct(
        public string $id,
        public string $title,
        public array $properties,
        public array $reverses,
        public array $rows,
        public array $reverseCells,
        public array $titles = [],
    ) {}

    /**
     * The database `$id` among a space's records, or null if there's none (or the page isn't one).
     *
     * @param iterable<array{id: string, type: string, fields: array<string, mixed>, stamps?: array<string, mixed>}> $records
     */
    public static function fromRecords(string $id, iterable $records): ?self
    {
        $pages = [];
        $stamps = [];
        $properties = [];
        foreach ($records as $record) {
            if ($record['type'] === 'page' && ($record['fields']['purged'] ?? null) !== true) {
                $pages[$record['id']] = $record['fields'];
                $stamps[$record['id']] = $record['stamps'] ?? [];
            } elseif ($record['type'] === 'property' && ($record['fields']['deleted'] ?? null) !== true) {
                $properties[] = Property::fromFields($record['id'], $record['fields']);
            }
        }
        $page = $pages[$id] ?? null;
        if ($page === null || ($page['kind'] ?? null) !== 'database') {
            return null;
        }
        $own = array_values(array_filter($properties, static fn(Property $property): bool => $property->database === $id));
        usort($own, Row::compare(...));
        $reverses = array_values(array_filter(
            $properties,
            static fn(Property $property): bool => $property->type === 'relation' && $property->target === $id && $property->reverse !== null,
        ));
        usort($reverses, Row::compare(...));
        $rowsIn = static function (string $database) use ($pages, $stamps): array {
            $rows = [];
            foreach ($pages as $pageId => $fields) {
                // A row sealed by an encrypted space (Store::records()) isn't served: its fields would be sealed text.
                if (($fields['parent'] ?? null) === $database && ($fields['deleted'] ?? null) !== true && !isset($fields[Store::SEALED])) {
                    $rows[] = Row::fromFields((string) $pageId, $fields, $stamps[$pageId] ?? []);
                }
            }
            usort($rows, Row::compare(...));

            return $rows;
        };
        $reverseCells = [];
        foreach ($reverses as $relation) {
            $cells = [];
            foreach ($rowsIn($relation->database) as $source) {
                $targets = $relation->read($source->cells[$relation->id] ?? null);
                foreach (is_array($targets) ? $targets : [] as $target) {
                    if (is_string($target)) {
                        $cells[$target][] = $source->id;
                    }
                }
            }
            $reverseCells[$relation->id] = $cells;
        }

        $titles = [];
        foreach ($pages as $pageId => $fields) {
            $titles[(string) $pageId] = is_string($fields['title'] ?? null) ? $fields['title'] : '';
        }

        return new self($id, $titles[$id], $own, $reverses, $rowsIn($id), $reverseCells, $titles);
    }

    public function property(string $id): ?Property
    {
        foreach ($this->properties as $property) {
            if ($property->id === $id) {
                return $property;
            }
        }

        return null;
    }

    public function row(string $id): ?Row
    {
        foreach ($this->rows as $row) {
            if ($row->id === $id) {
                return $row;
            }
        }

        return null;
    }

    /**
     * A column by its key, as columns.ts's: "title" for the rows' names, a property's id, or REVERSE and a relation's
     * id. Null for none of them.
     *
     * @return array{kind: 'title'}|array{kind: 'property', property: Property}|array{kind: 'reverse', relation: Property}|null
     */
    public function column(string $key): ?array
    {
        if ($key === Title::TITLE_KEY) {
            return ['kind' => 'title'];
        }
        $property = $this->property($key);
        if ($property !== null) {
            return ['kind' => 'property', 'property' => $property];
        }
        foreach ($this->reverses as $relation) {
            if (self::REVERSE . $relation->id === $key) {
                return ['kind' => 'reverse', 'relation' => $relation];
            }
        }

        return null;
    }

    /** @return list<array{id: string, type: string, options: list<array{id: string, name: string}>}> as Title takes them */
    public function titleProperties(): array
    {
        return array_map(static fn(Property $property): array => $property->forTitle(), $this->properties);
    }
}
