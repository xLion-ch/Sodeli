<?php

declare(strict_types=1);

namespace Sodeli\Tests\CalDav;

use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;
use Sodeli\CalDav\Calendar;
use Sodeli\CalDav\Database;
use Sodeli\CalDav\Event;
use Sodeli\CalDav\ICalendar;

/** @phpstan-import-type DateValue from Event */
final class EventTest extends TestCase
{
    /**
     * @param DateValue                                      $date
     * @param list<array{string, string, array<string, string>}> $lines
     */
    #[DataProvider('dates')]
    public function testWritesDatesAsICalendar(array $date, array $lines): void
    {
        self::assertSame($lines, Event::dateLines($date));
    }

    /** @return iterable<string, array{DateValue, list<array{string, string, array<string, string>}>}> */
    public static function dates(): iterable
    {
        $day = ['VALUE' => 'DATE'];
        yield 'a day' => [['start' => '2026-12-01', 'end' => null], [['DTSTART', '20261201', $day], ['DTEND', '20261202', $day]]];
        yield 'days' => [['start' => '2026-12-30', 'end' => '2027-01-02'], [['DTSTART', '20261230', $day], ['DTEND', '20270103', $day]]];
        yield 'an end before the start' => [['start' => '2026-12-03', 'end' => '2026-12-01'], [['DTSTART', '20261203', $day], ['DTEND', '20261204', $day]]];
        yield 'a time' => [['start' => '2026-11-30T14:30+01:00', 'end' => null], [['DTSTART', '20261130T133000Z', []], ['DTEND', '20261130T143000Z', []]]];
        yield 'times' => [['start' => '2026-07-01T09:00+02:00', 'end' => '2026-07-01T17:15+02:00'], [['DTSTART', '20260701T070000Z', []], ['DTEND', '20260701T151500Z', []]]];
        yield 'a time to a day' => [['start' => '2026-11-30T22:00+01:00', 'end' => '2026-12-01'], [['DTSTART', '20261130T210000Z', []], ['DTEND', '20261201T230000Z', []]]];
        yield 'a time in UTC' => [['start' => '2026-11-30T14:30Z', 'end' => null], [['DTSTART', '20261130T143000Z', []], ['DTEND', '20261130T153000Z', []]]];
    }

    /**
     * @param list<string>   $lines the VEVENT's
     * @param DateValue|null $old
     * @param DateValue|null $expected
     */
    #[DataProvider('events')]
    public function testReadsDatesBack(array $lines, ?array $old, ?array $expected): void
    {
        $calendar = ICalendar::parse("BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\n" . implode("\r\n", $lines) . "\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n");
        self::assertNotNull($calendar);
        $event = ICalendar::components($calendar, 'VEVENT')[0] ?? null;
        self::assertNotNull($event);

        self::assertSame($expected, Event::dates($event, $old));
    }

    /** @return iterable<string, array{list<string>, DateValue|null, DateValue|null}> */
    public static function events(): iterable
    {
        yield 'a day' => [['DTSTART;VALUE=DATE:20261201', 'DTEND;VALUE=DATE:20261202'], null, ['start' => '2026-12-01', 'end' => null]];
        yield 'days' => [['DTSTART;VALUE=DATE:20261230', 'DTEND;VALUE=DATE:20270103'], null, ['start' => '2026-12-30', 'end' => '2027-01-02']];
        yield 'a day without an end' => [['DTSTART;VALUE=DATE:20261201'], null, ['start' => '2026-12-01', 'end' => null]];
        yield 'a time in a zone, in winter' => [['DTSTART;TZID=Europe/Zurich:20261130T143000', 'DTEND;TZID=Europe/Zurich:20261130T160000'], null, ['start' => '2026-11-30T14:30+01:00', 'end' => '2026-11-30T16:00+01:00']];
        yield 'a time in a zone, in summer' => [['DTSTART;TZID=Europe/Zurich:20260701T090000', 'DTEND;TZID=Europe/Zurich:20260701T091530'], null, ['start' => '2026-07-01T09:00+02:00', 'end' => '2026-07-01T09:15:30+02:00']];
        yield 'an hour is no end' => [['DTSTART;TZID=America/New_York:20261130T143000', 'DTEND;TZID=America/New_York:20261130T153000'], null, ['start' => '2026-11-30T14:30-05:00', 'end' => null]];
        yield 'a duration' => [['DTSTART;TZID=Europe/Zurich:20261130T143000', 'DURATION:PT2H'], null, ['start' => '2026-11-30T14:30+01:00', 'end' => '2026-11-30T16:30+01:00']];
        yield 'UTC, in the offset the row had' => [['DTSTART:20261130T133000Z', 'DTEND:20261130T153000Z'], ['start' => '2026-11-01T10:00+01:00', 'end' => null], ['start' => '2026-11-30T14:30+01:00', 'end' => '2026-11-30T16:30+01:00']];
        yield 'UTC, for a row without a time' => [['DTSTART:20261130T133000Z'], null, ['start' => '2026-11-30T13:30+00:00', 'end' => null]];
        yield 'an unknown zone, as floating' => [['DTSTART;TZID=Somewhere Else:20261130T143000'], ['start' => '2026-11-01T10:00+01:00', 'end' => null], ['start' => '2026-11-30T14:30+01:00', 'end' => null]];
        yield 'unmoved, kept as it was' => [['DTSTART:20261130T133000Z', 'DTEND:20261130T143000Z'], ['start' => '2026-11-30T14:30+01:00', 'end' => '2026-11-30T15:30+01:00'], ['start' => '2026-11-30T14:30+01:00', 'end' => '2026-11-30T15:30+01:00']];
        yield 'no start' => [['SUMMARY:Nothing'], null, null];
        yield 'not a date' => [['DTSTART:tomorrow'], null, null];
    }

    public function testMakesARowAnEventOfItsCalendar(): void
    {
        $database = Database::fromRecords('db', [
            ['id' => 'db', 'type' => 'page', 'fields' => ['kind' => 'database', 'title' => 'Tasks']],
            ['id' => 'due', 'type' => 'property', 'fields' => ['database' => 'db', 'name' => 'Due', 'type' => 'date', 'position' => 'a']],
            ['id' => 'done', 'type' => 'property', 'fields' => ['database' => 'db', 'name' => 'Done', 'type' => 'checkbox', 'position' => 'b']],
            ['id' => 'r1', 'type' => 'page', 'fields' => ['parent' => 'db', 'title' => 'Buy milk; and bread', 'position' => 'a', 'v_due' => ['start' => '2026-12-01', 'end' => null], 'v_done' => true], 'stamps' => ['title' => '001764547200000-0000-0123456789abcdef']],
            ['id' => 'r2', 'type' => 'page', 'fields' => ['parent' => 'db', 'title' => 'Undated', 'position' => 'b']],
            ['id' => 'r3', 'type' => 'page', 'fields' => ['parent' => 'db', 'title' => 'Open', 'position' => 'c', 'v_due' => ['start' => '2026-12-02', 'end' => null]]],
        ]);
        self::assertNotNull($database);
        $calendar = Calendar::fromFields('space', 'cal', [
            'database' => 'db',
            'name' => 'Done',
            'filters' => [['column' => 'done', 'op' => 'checked', 'value' => null]],
            'title' => [['column' => 'done'], ' ', ['column' => 'title']],
        ]);
        self::assertNotNull($calendar);

        $event = Event::of($calendar, $database, $database->rows[0], "Notes,\nmore");

        self::assertNotNull($event);
        self::assertSame(
            "BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Sodeli//CalDAV//EN\r\nCALSCALE:GREGORIAN\r\nBEGIN:VEVENT\r\nUID:r1\r\n"
            . "DTSTAMP:20251201T000000Z\r\nLAST-MODIFIED:20251201T000000Z\r\nSUMMARY:x Buy milk\; and bread\r\n"
            . "DTSTART;VALUE=DATE:20261201\r\nDTEND;VALUE=DATE:20261202\r\nDESCRIPTION:Notes\\,\\nmore\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n",
            $event->ics(),
        );
        self::assertSame('"' . sha1($event->ics()) . '"', $event->etag());
        self::assertNull(Event::of($calendar, $database, $database->rows[1]));
        self::assertNull(Event::of($calendar, $database, $database->rows[2]));
    }

    public function testFoldsAndUnfoldsLongLines(): void
    {
        $text = str_repeat('Grüezi mitenand, ', 10);
        $line = ICalendar::line('SUMMARY', ICalendar::escape($text));

        foreach (explode("\r\n", rtrim($line, "\r\n")) as $folded) {
            self::assertLessThanOrEqual(75, strlen($folded));
            self::assertTrue(mb_check_encoding($folded, 'UTF-8'));
        }
        $parsed = ICalendar::parse("BEGIN:VCALENDAR\r\n{$line}END:VCALENDAR\r\n");
        self::assertNotNull($parsed);
        self::assertSame($text, ICalendar::unescape($parsed['properties'][0]['value'] ?? ''));
    }

    public function testRefusesWhatIsntICalendar(): void
    {
        self::assertNull(ICalendar::parse("BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nEND:VCALENDAR\r\n"));
        self::assertNull(ICalendar::parse('<html></html>'));
    }
}
