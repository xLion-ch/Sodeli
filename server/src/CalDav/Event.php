<?php

declare(strict_types=1);

namespace Sodeli\CalDav;

/**
 * A row as an event of a calendar: its UID the row's id, its title from the calendar's template, its date property's
 * value as when it happens, and its notes. As iCalendar, a day is an all-day event and a time is in UTC; no end is a
 * day for a day and an hour for a time. Its ETag is a hash of the iCalendar text, so that it changes with anything
 * the event shows.
 *
 * Read back (dates()), a time with a TZID gets that zone's offset at that moment, as the app writes times with the
 * offset they were entered at; a time in UTC or without a zone keeps the offset the row's date had. An event that ends
 * when no end would make it end leaves the row without one, and one that didn't move leaves its value as it was.
 *
 * @phpstan-type DateValue array{start: string, end: string|null}
 * @phpstan-import-type Component from ICalendar
 */
final readonly class Event
{
    public const string PRODID = '-//Sodeli//CalDAV//EN';

    /** @param DateValue $date */
    public function __construct(
        public string $uid,
        public string $summary,
        public array $date,
        public string $description,
        public int $updatedAt,
    ) {}

    /** The row as an event of the calendar; null when it isn't one: without a date, or not passing the filter. */
    public static function of(Calendar $calendar, Database $database, Row $row, string $description = ''): ?self
    {
        $property = $calendar->dateProperty($database);
        $date = $property?->read($row->cells[$property->id] ?? null);
        if (!is_array($date) || !isset($date['start']) || !Filters::passes($database, $row, $calendar->filters)) {
            return null;
        }
        $summary = Title::render($calendar->title, $row->title, $row->cells, $database->titleProperties());

        /** @var DateValue $date */
        return new self($row->id, $summary, $date, $description, $row->updatedAt);
    }

    public function ics(): string
    {
        $stamp = gmdate('Ymd\THis\Z', intdiv(max($this->updatedAt, 0), 1000));
        $lines = ICalendar::line('BEGIN', 'VCALENDAR')
            . ICalendar::line('VERSION', '2.0')
            . ICalendar::line('PRODID', self::PRODID)
            . ICalendar::line('CALSCALE', 'GREGORIAN')
            . ICalendar::line('BEGIN', 'VEVENT')
            . ICalendar::line('UID', $this->uid)
            . ICalendar::line('DTSTAMP', $stamp)
            . ICalendar::line('LAST-MODIFIED', $stamp)
            . ICalendar::line('SUMMARY', ICalendar::escape($this->summary));
        foreach (self::dateLines($this->date) as [$name, $value, $params]) {
            $lines .= ICalendar::line($name, $value, $params);
        }
        if ($this->description !== '') {
            $lines .= ICalendar::line('DESCRIPTION', ICalendar::escape($this->description));
        }

        return $lines . ICalendar::line('END', 'VEVENT') . ICalendar::line('END', 'VCALENDAR');
    }

    public function etag(): string
    {
        return '"' . sha1($this->ics()) . '"';
    }

    /**
     * DTSTART and DTEND for a date value.
     *
     * @param DateValue $date
     *
     * @return list<array{string, string, array<string, string>}>
     */
    public static function dateLines(array $date): array
    {
        [$start, $end, $allDay] = self::bounds($date);
        if ($allDay) {
            return [['DTSTART', $start, ['VALUE' => 'DATE']], ['DTEND', $end, ['VALUE' => 'DATE']]];
        }

        return [['DTSTART', $start, []], ['DTEND', $end, []]];
    }

    /**
     * The date value a VEVENT gives, from the row's date before (null for none), or null if it has no DTSTART that
     * can be read.
     *
     * @param Component      $event
     * @param DateValue|null $old
     *
     * @return DateValue|null
     */
    public static function dates(array $event, ?array $old): ?array
    {
        $dtstart = ICalendar::first($event, 'DTSTART');
        $start = $dtstart === null ? null : self::moment($dtstart, $old['start'] ?? null);
        if ($start === null) {
            return null;
        }
        $dtend = ICalendar::first($event, 'DTEND');
        $end = $dtend === null ? null : self::moment($dtend, $old['start'] ?? null);
        $duration = ICalendar::first($event, 'DURATION');
        if ($end === null && $duration !== null) {
            $end = self::after($start, $duration['value']);
        }
        if ($end !== null && strlen($end) === 10 && strlen($start) === 10) {
            // An all-day event's end is the day after its last.
            $end = (new \DateTimeImmutable($end))->modify('-1 day')->format('Y-m-d');
        }
        $date = ['start' => $start, 'end' => $end];
        if ($old !== null && self::bounds($old) === self::bounds($date)) {
            return $old;
        }
        // No end is a day for a day and an hour for a time: an event that ends then has none.
        if (self::bounds(['start' => $start, 'end' => null]) === self::bounds($date)) {
            $date['end'] = null;
        }

        return $date;
    }

    /**
     * When an event of the value starts and ends, as iCalendar has them, and whether it's all day: days as Ymd, the
     * end the day after the last; times in UTC as Ymd\THis\Z. An end before the start counts as none.
     *
     * @param DateValue $date
     *
     * @return array{string, string, bool}
     */
    private static function bounds(array $date): array
    {
        $start = $date['start'];
        $end = $date['end'];
        if (strlen($start) === 10) {
            $first = new \DateTimeImmutable($start);
            $last = $end === null ? $first : new \DateTimeImmutable(substr($end, 0, 10));
            $last = $last < $first ? $first : $last;

            return [$first->format('Ymd'), $last->modify('+1 day')->format('Ymd'), true];
        }
        $from = new \DateTimeImmutable($start);
        $to = match (true) {
            $end === null => null,
            // A day as the end of a time: the end of that day, in the start's offset.
            strlen($end) === 10 => (new \DateTimeImmutable($end . 'T00:00:00' . $from->format('P')))->modify('+1 day'),
            default => new \DateTimeImmutable($end),
        };
        if ($to === null || $to <= $from) {
            $to = $from->modify('+1 hour');
        }
        $utc = new \DateTimeZone('UTC');

        return [$from->setTimezone($utc)->format('Ymd\THis\Z'), $to->setTimezone($utc)->format('Ymd\THis\Z'), false];
    }

    /**
     * A DTSTART's or DTEND's value as the app writes dates: a day, or a time with an offset.
     *
     * @param array{name: string, params: array<string, string>, value: string} $property
     */
    private static function moment(array $property, ?string $old): ?string
    {
        $value = trim($property['value']);
        if (preg_match('/^(\d{4})(\d{2})(\d{2})$/', $value, $day) === 1) {
            return checkdate((int) $day[2], (int) $day[3], (int) $day[1]) ? "{$day[1]}-{$day[2]}-{$day[3]}" : null;
        }
        if (preg_match('/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z?)$/', $value, $time) !== 1) {
            return null;
        }
        $local = "{$time[1]}-{$time[2]}-{$time[3]}T{$time[4]}:{$time[5]}:{$time[6]}";
        $zone = self::zone($time[7] === 'Z' ? 'UTC' : ($property['params']['TZID'] ?? null));
        $moment = \DateTimeImmutable::createFromFormat('Y-m-d\TH:i:s', $local, $zone ?? self::offsetOf($old));
        if ($moment === false) {
            return null;
        }
        if ($time[7] === 'Z' || $zone === null) {
            // In UTC, or floating: in the offset the row's date had, else UTC's.
            $moment = $moment->setTimezone(self::offsetOf($old));
        }

        return $moment->format($moment->format('s') === '00' ? 'Y-m-d\TH:iP' : 'Y-m-d\TH:i:sP');
    }

    private static function zone(?string $name): ?\DateTimeZone
    {
        if ($name === null || $name === '') {
            return null;
        }
        try {
            return new \DateTimeZone($name);
        } catch (\Exception) {
            return null;
        }
    }

    /** The offset of a date's time, as a zone; UTC for a day or none. */
    private static function offsetOf(?string $value): \DateTimeZone
    {
        if ($value !== null && preg_match('/([+-]\d{2}:\d{2})$/', $value, $match) === 1) {
            return new \DateTimeZone($match[1]);
        }

        return new \DateTimeZone('UTC');
    }

    /** The moment a DURATION after a start, in the start's form; null for one that can't be read. */
    private static function after(string $start, string $duration): ?string
    {
        if (preg_match('/^\+?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/', trim($duration), $parts) !== 1) {
            return null;
        }
        $days = (int) ($parts[1] ?? 0) * 7 + (int) ($parts[2] ?? 0);
        $seconds = (int) ($parts[3] ?? 0) * 3600 + (int) ($parts[4] ?? 0) * 60 + (int) ($parts[5] ?? 0);
        $from = new \DateTimeImmutable($start);
        $to = $from->modify("+{$days} days +{$seconds} seconds");
        if (strlen($start) === 10) {
            return $to->format('Y-m-d');
        }

        return $to->format($to->format('s') === '00' ? 'Y-m-d\TH:iP' : 'Y-m-d\TH:i:sP');
    }
}
