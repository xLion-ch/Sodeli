<?php

declare(strict_types=1);

namespace Sodeli\CalDav;

/** A calendar's events: its database's rows with a date that pass its filter, in the rows' order. */
final readonly class Events
{
    public function __construct(private Store $store) {}

    /** @return list<Event> */
    public function of(Calendar $calendar): array
    {
        $database = $this->store->database($calendar);
        if ($database === null) {
            return [];
        }
        $events = [];
        foreach ($database->rows as $row) {
            $event = Event::of($calendar, $database, $row);
            if ($event !== null) {
                $events[] = $event;
            }
        }

        return $events;
    }

    /** The row's event in the calendar, or null when it isn't one. */
    public function find(Calendar $calendar, string $rowId): ?Event
    {
        $database = $this->store->database($calendar);
        $row = $database?->row($rowId);

        return $database === null || $row === null ? null : Event::of($calendar, $database, $row);
    }
}
