<?php

declare(strict_types=1);

namespace Sodeli\CalDav;

use Sodeli\Sync\Encryption;
use Sodeli\Sync\Position;
use Sodeli\Sync\Role;
use Sodeli\Sync\ServerWrites;

/**
 * An event changed, made or deleted in a calendar app, written to its row as the calendar password's device: its title
 * back into the row's name and cells (Title), its date into the calendar's date property (Event::dates()). Readers'
 * calendars are read-only, and an ETag that doesn't match refuses the change.
 *
 * An event made there is a row, its id the event's address's name (Dav::rowId()), at the database's end, with the calendar's values for new events
 * (the filter's "is" conditions, the explicit values winning) and what its title says over them (a title that leaves a
 * checkbox unticked or a select empty doesn't undo them). An event moved to another calendar is the same row, by its
 * UID, with that calendar's values: moved into its database if it was in another of the space. Deleted, the row goes
 * into the trash; a delete of a row that isn't an event of the calendar (any more) is ignored, as the old calendar's
 * after a move. Recurring events are refused, and alerts ignored.
 *
 * @phpstan-import-type Component from ICalendar
 */
final readonly class EventWrites
{
    public function __construct(
        private Store $store,
        private Events $events,
        private ServerWrites $writes,
    ) {}

    /**
     * PUT: writes the event to its row; answers 201 for an event made, 204 for one changed.
     *
     * @throws DavError
     */
    public function put(Calendar $calendar, Role $role, string $rowId, string $body, string $ifMatch, string $ifNoneMatch, int $userId, int $deviceId): int
    {
        if (!$role->canWrite()) {
            throw new DavError(403, 'read-only');
        }
        $event = self::event($body);
        $current = $this->events->find($calendar, $rowId);
        self::checkPreconditions($current, $ifMatch, $ifNoneMatch);
        $database = $this->store->database($calendar);
        if ($database === null) {
            throw new DavError(404, 'not-found');
        }
        $row = $database->row($rowId);
        if ($current !== null && $row !== null) {
            $this->write($calendar, $userId, $deviceId, $rowId, ...$this->changes($calendar, $database, $row, $event, false));

            return 204;
        }
        // Made here, moved here from another calendar, or brought back from the trash.
        $record = $this->store->record($calendar->space, $rowId);
        if ($record !== null && ($record['type'] !== 'page' || ($record['fields']['purged'] ?? null) === true || !is_string($record['fields']['parent'] ?? null))) {
            throw new DavError(403, 'not-a-row');
        }
        $existing = $record === null ? null : Row::fromFields($rowId, $record['fields']);
        [$set, $blocks] = $this->changes($calendar, $database, $existing ?? new Row($rowId, '', 'V', []), $event, true);
        // A new row under a plain database is plain too, as a device makes it (app/src/store/derived.ts): readable here,
        // in an encrypted space, and kept so by the devices that edit it.
        if ($record === null && Encryption::isPlainValue($this->store->record($calendar->space, $calendar->database)['fields']['plain'] ?? null)) {
            $set['plain'] = true;
        }
        if ($record === null || $record['fields']['parent'] !== $calendar->database) {
            $set['parent'] = $calendar->database;
            $last = $database->rows === [] ? null : $database->rows[count($database->rows) - 1]->position;
            $set['position'] = Position::between($last, null);
            $set['title'] ??= $existing === null ? '' : $existing->title;
        }
        if (($record['fields']['deleted'] ?? null) === true) {
            $set['deleted'] = false;
        }
        $this->write($calendar, $userId, $deviceId, $rowId, $set, $blocks);

        return $record === null ? 201 : 204;
    }

    /**
     * MOVE to another of the account's calendars: the same row, with that calendar's values for new events, moved
     * into its database (with its date) if it was in another of the space; answers 201. Between spaces, the row is
     * made again there and trashed here, as a PUT there and a DELETE here would.
     *
     * @throws DavError
     */
    public function move(Calendar $from, Role $fromRole, Calendar $to, Role $toRole, string $rowId, int $userId, int $deviceId): int
    {
        if (!$fromRole->canWrite() || !$toRole->canWrite()) {
            throw new DavError(403, 'read-only');
        }
        $current = $this->events->find($from, $rowId);
        if ($current === null) {
            throw new DavError(404, 'not-found');
        }
        if ($to->key() === $from->key()) {
            return 204;
        }
        if ($to->space !== $from->space) {
            $this->put($to, $toRole, $rowId, $current->ics(), '', '', $userId, $deviceId);
            $this->write($from, $userId, $deviceId, $rowId, ['deleted' => true, 'deletedAt' => (int) floor(microtime(true) * 1000)]);

            return 201;
        }
        $database = $this->store->database($to);
        $source = $this->store->database($from);
        $row = $source?->row($rowId);
        if ($database === null || $source === null || $row === null) {
            throw new DavError(404, 'not-found');
        }
        $set = [];
        foreach (self::newValues($to, $database)['cells'] as $property => $value) {
            if (($row->cells[$property] ?? null) !== $value) {
                $set[Row::CELL . $property] = $value;
            }
        }
        if ($database->id !== $source->id) {
            $set['parent'] = $database->id;
            $last = $database->rows === [] ? null : $database->rows[count($database->rows) - 1]->position;
            $set['position'] = Position::between($last, null);
            $target = $to->dateProperty($database);
            if ($target !== null) {
                $set[Row::CELL . $target->id] = $current->date;
            }
        }
        $this->write($from, $userId, $deviceId, $rowId, $set);

        return 201;
    }

    /**
     * DELETE: the row into the trash.
     *
     * @throws DavError
     */
    public function delete(Calendar $calendar, Role $role, string $rowId, string $ifMatch, int $userId, int $deviceId): void
    {
        if (!$role->canWrite()) {
            throw new DavError(403, 'read-only');
        }
        $current = $this->events->find($calendar, $rowId);
        if ($current === null) {
            // Not an event of the calendar (any more): moved to another, say, whose delete this is.
            return;
        }
        self::checkPreconditions($current, $ifMatch, '');
        $this->write($calendar, $userId, $deviceId, $rowId, ['deleted' => true, 'deletedAt' => (int) floor(microtime(true) * 1000)]);
    }

    /**
     * The fields of the row that the event changes: its name and the cells its title shows, its date, and the cells
     * its notes show (Notes); for a row new to the calendar, the calendar's values for new events first. And the
     * writes to its page's blocks that its notes make.
     *
     * @param Component $event
     *
     * @return array{array<string, mixed>, list<array{record: string, type: string, set: array<string, mixed>}>}
     */
    private function changes(Calendar $calendar, Database $database, Row $row, array $event, bool $new): array
    {
        $summary = ICalendar::first($event, 'SUMMARY');
        $parsed = Title::parse($calendar->title, ICalendar::unescape($summary['value'] ?? ''), $database->titleProperties());
        $values = [];
        $title = $parsed['title'] ?? null;
        if ($new) {
            $made = self::newValues($calendar, $database);
            $title ??= $made['title'];
            $values = $made['cells'];
            // What the title leaves empty doesn't undo the calendar's values.
            $parsed['cells'] = array_filter($parsed['cells'], static fn(mixed $value): bool => !Property::isEmpty($value));
        }
        $notes = ['cells' => [], 'blocks' => []];
        $description = ICalendar::first($event, 'DESCRIPTION');
        if ($description !== null) {
            $blocks = $new && $database->row($row->id) === null ? [] : ($this->store->blocks($calendar, $database)[$row->id] ?? []);
            $notes = Notes::read($calendar, $database, $row, $blocks, ICalendar::unescape($description['value']));
        }
        $set = [];
        if ($title !== null && $title !== $row->title) {
            $set['title'] = mb_substr($title, 0, 500);
        }
        foreach ([...$values, ...$notes['cells'], ...$parsed['cells']] as $property => $value) {
            if (($row->cells[$property] ?? null) !== $value) {
                $set[Row::CELL . $property] = is_string($value) ? mb_substr($value, 0, 10_000) : $value;
            }
        }
        $property = $calendar->dateProperty($database);
        if ($property !== null) {
            $old = $property->read($row->cells[$property->id] ?? null);
            /** @var array{start: string, end: string|null}|null $old */
            $date = Event::dates($event, is_array($old) ? $old : null);
            if ($date !== null && $date !== $old) {
                $set[Row::CELL . $property->id] = $date;
            }
        }

        return [$set, $notes['blocks']];
    }

    /**
     * The cells an event made in the calendar starts with, as cellsFor() in app/src/database/query.ts makes a view's new
     * rows: what the filter's conditions set (a ticked checkbox, an option, a text, a number, an option or a related
     * row among others, a day), with the calendar's own values over them; and the name a filter on it sets.
     *
     * @return array{title: string|null, cells: array<string, mixed>}
     */
    private static function newValues(Calendar $calendar, Database $database): array
    {
        $title = null;
        $cells = [];
        foreach ($calendar->filters as ['column' => $key, 'op' => $op, 'value' => $value]) {
            $column = $database->column($key);
            if ($column === null || $column['kind'] === 'reverse') {
                continue;
            }
            $type = $column['kind'] === 'title' ? 'text' : $column['property']->type;
            if ($op === 'checked') {
                $cells[$key] = true;
            }
            if ($value === null || $value === '') {
                continue;
            }
            if ($op === 'is' && ($type === 'text' || $type === 'url')) {
                if ($column['kind'] === 'title') {
                    $title = (string) $value;
                } else {
                    $cells[$key] = (string) $value;
                }
            } elseif ($op === 'is' && $type === 'select') {
                $cells[$key] = (string) $value;
            } elseif ($op === 'is' && $type === 'number' && is_numeric($value)) {
                $cells[$key] = $value + 0;
            } elseif ($op === 'contains' && ($type === 'multiSelect' || $type === 'relation')) {
                $cells[$key] = [(string) $value];
            } elseif ($op === 'is' && $type === 'date') {
                $cells[$key] = ['start' => (string) $value, 'end' => null];
            }
        }
        foreach ($calendar->values as $key => $value) {
            if ($database->property($key) !== null) {
                $cells[$key] = $value;
            }
        }

        return ['title' => $title, 'cells' => $cells];
    }

    /**
     * @param array<string, mixed>                                                   $set    the row's fields
     * @param list<array{record: string, type: string, set: array<string, mixed>}> $blocks its page's blocks'
     */
    private function write(Calendar $calendar, int $userId, int $deviceId, string $rowId, array $set, array $blocks = []): void
    {
        $writes = $set === [] ? $blocks : [['record' => $rowId, 'type' => 'page', 'set' => $set], ...$blocks];
        if ($writes === []) {
            return;
        }
        $this->writes->write($calendar->space, $userId, $deviceId, $writes);
        $this->store->forget($calendar->space);
    }

    /**
     * The one VEVENT of an iCalendar body. Recurring events are refused: a row has one date. Its UID needn't be its
     * address's name: the address names the row, whose id is the UID the event has from then on.
     *
     * @return Component
     *
     * @throws DavError
     */
    private static function event(string $body): array
    {
        $calendar = ICalendar::parse($body);
        $events = $calendar === null ? [] : ICalendar::components($calendar, 'VEVENT');
        if ($calendar === null || $calendar['name'] !== 'VCALENDAR' || $events === []) {
            throw new DavError(415, 'not-an-event');
        }
        $event = $events[0];
        foreach (['RRULE', 'RDATE', 'RECURRENCE-ID'] as $recurring) {
            if (count($events) > 1 || ICalendar::first($event, $recurring) !== null) {
                throw new DavError(403, 'recurring');
            }
        }
        if (ICalendar::first($event, 'DTSTART') === null) {
            throw new DavError(400, 'no-start');
        }

        return $event;
    }

    /** @throws DavError 412 when If-Match or If-None-Match doesn't hold */
    private static function checkPreconditions(?Event $current, string $ifMatch, string $ifNoneMatch): void
    {
        $ifMatch = trim($ifMatch);
        if ($ifMatch !== '' && ($current === null || ($ifMatch !== '*' && !in_array($current->etag(), array_map('trim', explode(',', $ifMatch)), true)))) {
            throw new DavError(412, 'etag');
        }
        if (trim($ifNoneMatch) === '*' && $current !== null) {
            throw new DavError(412, 'exists');
        }
    }
}
