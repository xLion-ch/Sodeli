<?php

declare(strict_types=1);

namespace Sodeli\CalDav;

use Sodeli\Sync\Role;
use Sodeli\Sync\ServerWrites;

/**
 * An event changed or deleted in a calendar app, written to its row as the calendar password's device: its title
 * back into the row's name and cells (Title), its date into the calendar's date property (Event::dates()). Deleted,
 * the row goes into the trash. Readers' calendars are read-only, and an ETag that doesn't match refuses the change.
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
        $event = self::event($body, $rowId);
        $current = $this->events->find($calendar, $rowId);
        self::checkPreconditions($current, $ifMatch, $ifNoneMatch);
        $database = $this->store->database($calendar);
        $row = $database?->row($rowId);
        if ($database === null || $row === null || $current === null) {
            throw new DavError(403, 'not-an-event');
        }
        $this->write($calendar, $userId, $deviceId, $rowId, $this->changes($calendar, $database, $row, $event));

        return 204;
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
            throw new DavError(404, 'not-found');
        }
        self::checkPreconditions($current, $ifMatch, '');
        $this->write($calendar, $userId, $deviceId, $rowId, ['deleted' => true, 'deletedAt' => (int) floor(microtime(true) * 1000)]);
    }

    /**
     * The fields of the row that the event changes: its name and the cells its title shows, and its date.
     *
     * @param Component $event
     *
     * @return array<string, mixed>
     */
    private function changes(Calendar $calendar, Database $database, Row $row, array $event): array
    {
        $set = [];
        $summary = ICalendar::first($event, 'SUMMARY');
        $parsed = Title::parse($calendar->title, ICalendar::unescape($summary['value'] ?? ''), $database->titleProperties());
        if (isset($parsed['title']) && $parsed['title'] !== $row->title) {
            $set['title'] = mb_substr($parsed['title'], 0, 500);
        }
        foreach ($parsed['cells'] as $property => $value) {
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

        return $set;
    }

    /** @param array<string, mixed> $set */
    private function write(Calendar $calendar, int $userId, int $deviceId, string $rowId, array $set): void
    {
        if ($set === []) {
            return;
        }
        $this->writes->write($calendar->space, $userId, $deviceId, [['record' => $rowId, 'type' => 'page', 'set' => $set]]);
        $this->store->forget($calendar->space);
    }

    /**
     * The one VEVENT of an iCalendar body, of the UID its address names. Recurring events are refused: a row has one
     * date.
     *
     * @return Component
     *
     * @throws DavError
     */
    private static function event(string $body, string $rowId): array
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
        if (trim(ICalendar::first($event, 'UID')['value'] ?? '') !== $rowId) {
            throw new DavError(400, 'uid');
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
