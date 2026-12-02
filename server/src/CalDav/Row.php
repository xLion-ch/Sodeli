<?php

declare(strict_types=1);

namespace Sodeli\CalDav;

/** A database's row: a page whose parent the database is, with its cells by property id (fields `v_<id>`). */
final readonly class Row
{
    public const string CELL = 'v_';

    /**
     * @param array<string, mixed> $cells     by property id, as stored
     * @param int                  $updatedAt when it last changed, in milliseconds: its fields' latest stamp's time
     */
    public function __construct(
        public string $id,
        public string $title,
        public string $position,
        public array $cells,
        public int $updatedAt = 0,
    ) {}

    /**
     * @param array<string, mixed> $fields
     * @param array<string, mixed> $stamps the fields' stamps
     */
    public static function fromFields(string $id, array $fields, array $stamps = []): self
    {
        $cells = [];
        foreach ($fields as $field => $value) {
            if (str_starts_with($field, self::CELL)) {
                $cells[substr($field, strlen(self::CELL))] = $value;
            }
        }

        $updatedAt = 0;
        foreach ($stamps as $stamp) {
            if (is_string($stamp) && preg_match('/^\d{15}-/', $stamp) === 1) {
                $updatedAt = max($updatedAt, (int) substr($stamp, 0, 15));
            }
        }

        return new self($id, is_string($fields['title'] ?? null) ? $fields['title'] : '', self::position($fields['position'] ?? null), $cells, $updatedAt);
    }

    /** A position as position.ts's POSITION has it, else "V", as the app reads one. */
    public static function position(mixed $value): string
    {
        return is_string($value) && preg_match('/^[0-9A-Za-z]*[1-9A-Za-z]$/', $value) === 1 ? $value : 'V';
    }

    /** Siblings' order, as position.ts's compare(): by position, then by id. */
    public static function compare(Row|Property $a, Row|Property $b): int
    {
        return strcmp($a->position, $b->position) ?: strcmp($a->id, $b->id);
    }
}
