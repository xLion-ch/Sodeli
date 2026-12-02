<?php

declare(strict_types=1);

namespace Sodeli\CalDav;

/**
 * A database's property, a record of type "property", as app/src/store/databases.ts reads it: an unknown type reads
 * as text, a position that isn't one as "V".
 */
final readonly class Property
{
    public const array TYPES = ['text', 'number', 'select', 'multiSelect', 'date', 'checkbox', 'url', 'image', 'file', 'relation'];

    /** @param list<array{id: string, name: string, color: string}> $options */
    public function __construct(
        public string $id,
        public string $database,
        public string $name,
        public string $type,
        public string $position,
        public array $options,
        public ?string $target,
        public ?string $reverse,
    ) {}

    /** @param array<string, mixed> $fields */
    public static function fromFields(string $id, array $fields): self
    {
        $options = [];
        foreach (is_array($fields['options'] ?? null) ? $fields['options'] : [] as $option) {
            if (is_array($option) && is_string($option['id'] ?? null) && is_string($option['name'] ?? null) && is_string($option['color'] ?? null)) {
                $options[] = ['id' => $option['id'], 'name' => $option['name'], 'color' => $option['color']];
            }
        }
        $type = $fields['type'] ?? null;

        return new self(
            $id,
            is_string($fields['database'] ?? null) ? $fields['database'] : '',
            is_string($fields['name'] ?? null) ? $fields['name'] : '',
            is_string($type) && in_array($type, self::TYPES, true) ? $type : 'text',
            Row::position($fields['position'] ?? null),
            $options,
            is_string($fields['target'] ?? null) ? $fields['target'] : null,
            is_string($fields['reverse'] ?? null) ? $fields['reverse'] : null,
        );
    }

    public function hasOption(mixed $id): bool
    {
        foreach ($this->options as $option) {
            if ($option['id'] === $id) {
                return true;
            }
        }

        return false;
    }

    /** @return array{id: string, type: string, options: list<array{id: string, name: string}>} as Title takes it */
    public function forTitle(): array
    {
        return [
            'id' => $this->id,
            'type' => $this->type,
            'options' => array_map(static fn(array $option): array => ['id' => $option['id'], 'name' => $option['name']], $this->options),
        ];
    }

    /**
     * A cell as this property's type reads it, as readCell() in databases.ts: anything else is empty (null, or [] for
     * lists).
     *
     * @return string|int|float|bool|list<string>|list<array{url: string, name: string}>|array{start: string, end: string|null}|null
     */
    public function read(mixed $raw): string|int|float|bool|array|null
    {
        switch ($this->type) {
            case 'text':
            case 'url':
                return is_string($raw) ? $raw : null;
            case 'number':
                return (is_int($raw) || is_float($raw)) && is_finite((float) $raw) ? $raw : null;
            case 'checkbox':
                return $raw === true;
            case 'select':
                return is_string($raw) && $this->hasOption($raw) ? $raw : null;
            case 'multiSelect':
                return is_array($raw) ? array_values(array_filter($raw, fn(mixed $id): bool => is_string($id) && $this->hasOption($id))) : [];
            case 'relation':
                return is_array($raw) ? array_values(array_filter($raw, is_string(...))) : [];
            case 'image':
            case 'file':
                $files = [];
                foreach (is_array($raw) ? $raw : [] as $item) {
                    $url = is_array($item) ? ($item['url'] ?? null) : null;
                    if (is_array($item) && is_string($url) && preg_match('/^sodeli-file:[A-Za-z0-9_-]{22}$/', $url) === 1) {
                        $files[] = ['url' => $url, 'name' => is_string($item['name'] ?? null) ? $item['name'] : ''];
                    }
                }

                return $files;
            default:
                if (!is_array($raw) || !self::isDate($raw['start'] ?? null)) {
                    return null;
                }

                return ['start' => $raw['start'], 'end' => self::isDate($raw['end'] ?? null) ? $raw['end'] : null];
        }
    }

    /** @phpstan-assert-if-true string $value */
    public static function isDate(mixed $value): bool
    {
        return is_string($value) && preg_match('/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2})?(Z|[+-]\d{2}:\d{2}))?$/', $value) === 1;
    }

    /** Whether a cell is empty: no text, no number, unchecked, no option, no date, no related row. */
    public static function isEmpty(mixed $value): bool
    {
        return $value === null || $value === '' || $value === false || $value === [];
    }
}
