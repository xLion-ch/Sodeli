<?php

declare(strict_types=1);

namespace Sodeli\CalDav;

/** A calendar's events: its database's rows with a date that pass its filter, in the rows' order, with their notes. */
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
        $blocks = $this->store->blocks($calendar, $database);
        $events = [];
        foreach ($database->rows as $row) {
            $event = Event::of($calendar, $database, $row, Notes::render($calendar, $database, $row, $blocks[$row->id] ?? []));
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

        if ($database === null || $row === null) {
            return null;
        }

        return Event::of($calendar, $database, $row, Notes::render($calendar, $database, $row, $this->store->blocks($calendar, $database)[$rowId] ?? []));
    }
}
