<?php

declare(strict_types=1);

namespace Sodeli\CalDav;

/**
 * A database's calendar, a record of type "calendar" as app/src/store/calendars.ts writes it: the rows with a date
 * that pass its filter, titled by its template, with values for the events made in calendar apps, and a colour.
 *
 * @phpstan-import-type Filter from Filters
 * @phpstan-import-type Part from Title
 */
final readonly class Calendar
{
    /** The theme's colours (app/src/store/databases.ts's OPTION_COLORS), as Mantine's filled shade, for calendar apps. */
    public const array COLORS = [
        'gray' => '#868E96',
        'red' => '#FA5252',
        'orange' => '#FD7E14',
        'yellow' => '#FAB005',
        'green' => '#40C057',
        'teal' => '#12B886',
        'blue' => '#228BE6',
        'violet' => '#7950F2',
        'pink' => '#E64980',
    ];

    /**
     * @param list<Filter>         $filters
     * @param list<Part>           $title
     * @param array<string, mixed> $values  by property id
     */
    public function __construct(
        public string $space,
        public string $id,
        public string $database,
        public string $name,
        public string $position,
        public ?string $date,
        public array $filters,
        public array $title,
        public array $values,
        public string $color,
    ) {}

    /**
     * A calendar from its record's fields; null for one in the trash.
     *
     * @param array<string, mixed> $fields
     */
    public static function fromFields(string $space, string $id, array $fields): ?self
    {
        if (($fields['deleted'] ?? null) === true) {
            return null;
        }
        $title = [];
        foreach (is_array($fields['title'] ?? null) ? $fields['title'] : [] as $part) {
            if (is_string($part)) {
                $title[] = $part;
            } elseif (is_array($part) && is_string($part['column'] ?? null)) {
                $title[] = ['column' => $part['column']];
            }
        }
        $values = [];
        foreach (is_array($fields['values'] ?? null) ? $fields['values'] : [] as $key => $value) {
            $values[(string) $key] = $value;
        }
        $color = $fields['color'] ?? null;

        return new self(
            $space,
            $id,
            is_string($fields['database'] ?? null) ? $fields['database'] : '',
            is_string($fields['name'] ?? null) ? $fields['name'] : '',
            Row::position($fields['position'] ?? null),
            is_string($fields['date'] ?? null) ? $fields['date'] : null,
            Filters::fromField($fields['filters'] ?? null),
            $title,
            $values,
            is_string($color) && isset(self::COLORS[$color]) ? $color : 'teal',
        );
    }

    /** Its name in CalDAV's paths: its space's id and its own, which are unique together. */
    public function key(): string
    {
        return "{$this->space}.{$this->id}";
    }

    /** The property its events' dates come from: its own, else the database's first date property, as the app shows. */
    public function dateProperty(Database $database): ?Property
    {
        $chosen = $this->date === null ? null : $database->property($this->date);
        if ($chosen !== null && $chosen->type === 'date') {
            return $chosen;
        }
        foreach ($database->properties as $property) {
            if ($property->type === 'date') {
                return $property;
            }
        }

        return null;
    }

    /** Its colour as calendar apps take it: #RRGGBBAA. */
    public function hexColor(): string
    {
        return self::COLORS[$this->color] . 'FF';
    }
}
