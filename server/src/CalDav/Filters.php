<?php

declare(strict_types=1);

namespace Sodeli\CalDav;

/**
 * Views' and calendars' filters, as app/src/database/query.ts means them, tested on the same cases (tests/fixtures/
 * calendar-filters.json): a row passes when it meets them all; a filter on a column that's gone, or with a condition
 * its column's type doesn't offer, counts for nothing, and one still without a value lets every row through.
 *
 * One difference: the app reads a date with a time on the device's own day, the server on the day it was written
 * with, in the offset it was entered at. They differ only for times entered elsewhere close to midnight.
 *
 * Views' filters may count dates from today (a `relative` beside a null `value`); calendars' don't, since a calendar app
 * wouldn't learn that its events changed at midnight. Such a filter reaches the server as one still without a value.
 *
 * @phpstan-type Filter array{column: string, op: string, value: string|int|float|null}
 */
final class Filters
{
    /** The conditions each type of column offers, as query.ts's OPS. */
    public const array OPS = [
        'text' => ['contains', 'notContains', 'is', 'isNot', 'empty', 'notEmpty'],
        'url' => ['contains', 'notContains', 'is', 'isNot', 'empty', 'notEmpty'],
        'number' => ['is', 'isNot', 'gt', 'lt', 'empty', 'notEmpty'],
        'select' => ['is', 'isNot', 'empty', 'notEmpty'],
        'multiSelect' => ['contains', 'notContains', 'empty', 'notEmpty'],
        'date' => ['is', 'before', 'after', 'empty', 'notEmpty'],
        'checkbox' => ['checked', 'unchecked'],
        'relation' => ['contains', 'notContains', 'empty', 'notEmpty'],
        'image' => ['notEmpty', 'empty'],
        'file' => ['notEmpty', 'empty'],
    ];

    /**
     * The filters of a record's field, those that are filters at all, as views.ts's isFilter().
     *
     * @return list<Filter>
     */
    public static function fromField(mixed $value): array
    {
        $filters = [];
        $ops = array_merge(...array_values(self::OPS));
        foreach (is_array($value) ? $value : [] as $filter) {
            if (!is_array($filter) || !is_string($filter['column'] ?? null) || !in_array($filter['op'] ?? null, $ops, true)) {
                continue;
            }
            $operand = $filter['value'] ?? null;
            if ($operand === null || is_string($operand) || is_int($operand) || is_float($operand)) {
                $filters[] = ['column' => $filter['column'], 'op' => (string) $filter['op'], 'value' => $operand];
            }
        }

        return $filters;
    }

    /** @param list<Filter> $filters */
    public static function passes(Database $database, Row $row, array $filters): bool
    {
        foreach ($filters as $filter) {
            $column = $database->column($filter['column']);
            if ($column === null) {
                continue;
            }
            $type = self::type($column);
            if (!in_array($filter['op'], self::OPS[$type] ?? [], true)) {
                continue;
            }
            if (!self::meets($type, self::value($database, $row, $column), $filter)) {
                return false;
            }
        }

        return true;
    }

    /**
     * The rows that pass, in their order.
     *
     * @param list<Filter> $filters
     *
     * @return list<Row>
     */
    public static function rows(Database $database, array $filters): array
    {
        return array_values(array_filter($database->rows, static fn(Row $row): bool => self::passes($database, $row, $filters)));
    }

    /** @param array{kind: 'title'}|array{kind: 'property', property: Property}|array{kind: 'reverse', relation: Property} $column */
    private static function type(array $column): string
    {
        return match ($column['kind']) {
            'title' => 'text',
            'reverse' => 'relation',
            'property' => $column['property']->type,
        };
    }

    /** @param array{kind: 'title'}|array{kind: 'property', property: Property}|array{kind: 'reverse', relation: Property} $column */
    private static function value(Database $database, Row $row, array $column): mixed
    {
        return match ($column['kind']) {
            'title' => $row->title,
            'reverse' => $database->reverseCells[$column['relation']->id][$row->id] ?? [],
            'property' => $column['property']->read($row->cells[$column['property']->id] ?? null),
        };
    }

    /** @param Filter $filter */
    private static function meets(string $type, mixed $value, array $filter): bool
    {
        $op = $filter['op'];
        $operand = $filter['value'];
        if ($op === 'empty') {
            return Property::isEmpty($value);
        }
        if ($op === 'notEmpty') {
            return !Property::isEmpty($value);
        }
        if ($op === 'checked') {
            return $value === true;
        }
        if ($op === 'unchecked') {
            return $value !== true;
        }
        if ($operand === null || $operand === '') {
            return true;
        }
        switch ($type) {
            case 'text':
            case 'url':
                $text = mb_strtolower(is_string($value) ? $value : '');
                $wanted = mb_strtolower((string) $operand);

                return match ($op) {
                    'contains' => str_contains($text, $wanted),
                    'notContains' => !str_contains($text, $wanted),
                    'is' => $text === $wanted,
                    default => $text !== $wanted,
                };
            case 'number':
                $wanted = self::number($operand);
                if (!is_int($value) && !is_float($value)) {
                    return $op === 'isNot';
                }

                return match ($op) {
                    'is' => $value == $wanted,
                    'isNot' => $value != $wanted,
                    'gt' => $value > $wanted,
                    default => $value < $wanted,
                };
            case 'select':
                return $op === 'is' ? $value === $operand : $value !== $operand;
            case 'multiSelect':
            case 'relation':
                $has = in_array((string) $operand, is_array($value) ? $value : [], true);

                return $op === 'contains' ? $has : !$has;
            case 'date':
                if (!is_array($value) || !is_string($value['start'] ?? null)) {
                    return false;
                }
                $first = substr($value['start'], 0, 10);
                $last = is_string($value['end'] ?? null) ? substr($value['end'], 0, 10) : $first;
                $last = $last < $first ? $first : $last;
                $day = (string) $operand;

                return match ($op) {
                    'is' => $first <= $day && $day <= $last,
                    'before' => $first < $day,
                    default => $last > $day,
                };
            default:
                // A checkbox has only "checked" and "unchecked", images and files only "empty" and "not empty", above.
                return true;
        }
    }

    /** A filter's number as JavaScript's Number() reads it: a number, or text of one; NAN for anything else. */
    private static function number(string|int|float $operand): float
    {
        if (!is_string($operand)) {
            return (float) $operand;
        }

        return is_numeric(trim($operand)) ? (float) trim($operand) : NAN;
    }
}
