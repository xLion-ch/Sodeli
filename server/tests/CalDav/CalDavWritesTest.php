<?php

declare(strict_types=1);

namespace Sodeli\Tests\CalDav;

final class CalDavWritesTest extends CalDavTestCase
{
    private const string UID = '9A3E5F7B-2C1D-4E6F-8A9B-0C1D2E3F4A5B';

    public function testMakesARowOfAnEventMadeThere(): void
    {
        $response = $this->dav('PUT', $this->calendar() . self::UID . '.ics', self::ics(self::UID, 'x Water the plants', 'DTSTART;VALUE=DATE:20261210'), ['If-None-Match' => '*']);

        self::assertSame(201, $response->getStatusCode(), (string) $response->getBody());
        $fields = $this->fields(self::UID);
        self::assertSame('Water the plants', $fields['title']);
        self::assertSame('db', $fields['parent']);
        self::assertTrue($fields['v_done']);
        // The calendar's filter asks for open tasks.
        self::assertSame('open', $fields['v_status']);
        self::assertSame(['start' => '2026-12-10', 'end' => null], $fields['v_due']);
        self::assertIsString($fields['position']);
        self::assertGreaterThan('c', $fields['position']);
        self::assertSame(200, $this->dav('GET', $this->calendar() . self::UID . '.ics')->getStatusCode());
        self::assertSame(412, $this->dav('PUT', $this->calendar() . self::UID . '.ics', self::ics(self::UID, 'Again', 'DTSTART;VALUE=DATE:20261210'), ['If-None-Match' => '*'])->getStatusCode());
    }

    public function testMakesARowPlainUnderAPlainDatabase(): void
    {
        $this->dav('PUT', $this->calendar() . 'before.ics', self::ics('before', 'Before', 'DTSTART;VALUE=DATE:20261210'));
        self::assertArrayNotHasKey('plain', $this->fields('before'));
        $this->push([['db', 'page', ['plain' => true]], ['r1', 'page', ['deleted' => true]]]);

        $response = $this->dav('PUT', $this->calendar() . self::UID . '.ics', self::ics(self::UID, 'Project A3', 'DTSTART:20261207T160000Z'), ['If-None-Match' => '*']);

        self::assertSame(201, $response->getStatusCode(), (string) $response->getBody());
        self::assertTrue($this->fields(self::UID)['plain']);
        // A row that was there keeps what it is: the devices make it plain, which can read it.
        self::assertSame(204, $this->dav('PUT', $this->calendar() . 'r1.ics', self::ics('r1', 'Buy milk', 'DTSTART;VALUE=DATE:20261201'))->getStatusCode());
        self::assertArrayNotHasKey('plain', $this->fields('r1'));
    }

    public function testTheCalendarsOwnValuesWin(): void
    {
        $this->push([['cal', 'calendar', ['values' => ['status' => 'closed', 'done' => true, 'gone' => 'x']]]]);

        $response = $this->dav('PUT', $this->calendar() . self::UID . '.ics', self::ics(self::UID, 'Tidy up', 'DTSTART;VALUE=DATE:20261210'));

        self::assertSame(201, $response->getStatusCode());
        $fields = $this->fields(self::UID);
        self::assertSame('closed', $fields['v_status']);
        // A title without "x" doesn't untick what the calendar ticks.
        self::assertTrue($fields['v_done']);
        self::assertArrayNotHasKey('v_gone', $fields);
    }

    public function testMovesARowToAnotherCalendarOfItsDatabase(): void
    {
        $this->push([['closed', 'calendar', [
            'database' => 'db',
            'name' => 'Closed tasks',
            'filters' => [['column' => 'status', 'op' => 'is', 'value' => 'closed']],
            'position' => 'W',
        ]]]);
        $closed = "/caldav/calendars/{$this->space}.closed/";

        // A calendar app puts the event into the new calendar, then deletes it from the old one.
        $put = $this->dav('PUT', "{$closed}r1.ics", self::ics('r1', 'Buy milk', 'DTSTART;VALUE=DATE:20261201'), ['If-None-Match' => '*']);
        $delete = $this->dav('DELETE', $this->calendar() . 'r1.ics');

        self::assertSame(204, $put->getStatusCode(), (string) $put->getBody());
        self::assertSame(204, $delete->getStatusCode());
        $fields = $this->fields('r1');
        self::assertSame('closed', $fields['v_status']);
        self::assertArrayNotHasKey('deleted', $fields);
        self::assertSame('a', $fields['position']);
        self::assertSame(200, $this->dav('GET', "{$closed}r1.ics")->getStatusCode());
        self::assertSame(404, $this->dav('GET', $this->calendar() . 'r1.ics')->getStatusCode());
    }

    public function testMovesARowToAnotherDatabasesCalendar(): void
    {
        $this->push([
            ['db2', 'page', ['title' => 'Errands', 'kind' => 'database', 'parent' => null, 'position' => 'W']],
            ['when', 'property', ['database' => 'db2', 'name' => 'When', 'type' => 'date', 'position' => 'a']],
            ['e1', 'page', ['title' => 'Post office', 'parent' => 'db2', 'position' => 'V', 'v_when' => ['start' => '2026-12-05', 'end' => null]]],
            ['errands', 'calendar', ['database' => 'db2', 'name' => 'Errands', 'position' => 'V']],
        ]);

        $response = $this->dav('PUT', "/caldav/calendars/{$this->space}.errands/r1.ics", self::ics('r1', 'Buy milk', 'DTSTART;VALUE=DATE:20261202'), ['If-None-Match' => '*']);

        self::assertSame(204, $response->getStatusCode(), (string) $response->getBody());
        $fields = $this->fields('r1');
        self::assertSame('db2', $fields['parent']);
        self::assertSame('W', $fields['position']);
        self::assertSame('Buy milk', $fields['title']);
        self::assertSame(['start' => '2026-12-02', 'end' => null], $fields['v_when']);
    }

    public function testBringsARowBackFromTheTrash(): void
    {
        $this->push([['r1', 'page', ['deleted' => true]]]);

        $response = $this->dav('PUT', $this->calendar() . 'r1.ics', self::ics('r1', 'Buy milk', 'DTSTART;VALUE=DATE:20261201'));

        self::assertSame(204, $response->getStatusCode());
        self::assertFalse($this->fields('r1')['deleted']);
    }

    public function testTakesTheRowsIdFromTheEventsAddress(): void
    {
        // A client whose event's UID isn't its name, and one that names events as it likes.
        self::assertSame(201, $this->dav('PUT', $this->calendar() . 'event-1.ics', self::ics('another-uid', 'Tidy up', 'DTSTART;VALUE=DATE:20261210'))->getStatusCode());
        self::assertSame('Tidy up', $this->fields('event-1')['title']);
        self::assertStringContainsString("UID:event-1\r\n", (string) $this->dav('GET', $this->calendar() . 'event-1.ics')->getBody());

        $odd = rawurlencode('e1b2c3@example.com') . '.ics';
        self::assertSame(201, $this->dav('PUT', $this->calendar() . $odd, self::ics('e1b2c3@example.com', 'Call', 'DTSTART;VALUE=DATE:20261211'))->getStatusCode());
        self::assertSame(200, $this->dav('GET', $this->calendar() . $odd)->getStatusCode());
        self::assertSame(204, $this->dav('DELETE', $this->calendar() . $odd)->getStatusCode());
        self::assertSame(['Call'], $this->column("SELECT JSON_UNQUOTE(JSON_EXTRACT(fields, '$.title')) FROM records WHERE JSON_EXTRACT(fields, '$.deleted') = true"));

        self::assertSame(403, $this->dav('PUT', $this->calendar() . 'db.ics', self::ics('db', 'Not a row', 'DTSTART;VALUE=DATE:20261210'))->getStatusCode());
    }

    public function testMovesAnEventByMove(): void
    {
        $this->push([['closed', 'calendar', [
            'database' => 'db',
            'name' => 'Closed tasks',
            'filters' => [['column' => 'status', 'op' => 'is', 'value' => 'closed']],
            'position' => 'W',
        ]]]);
        $closed = "/caldav/calendars/{$this->space}.closed/";

        $response = $this->dav('MOVE', $this->calendar() . 'r1.ics', '', ['Destination' => "https://sodeli.test{$closed}r1.ics", 'Overwrite' => 'F']);

        self::assertSame(201, $response->getStatusCode());
        self::assertSame('closed', $this->fields('r1')['v_status']);
        self::assertSame(200, $this->dav('GET', "{$closed}r1.ics")->getStatusCode());
        self::assertSame(404, $this->dav('GET', $this->calendar() . 'r1.ics')->getStatusCode());
    }

    public function testFindsNoToDos(): void
    {
        $query = '<C:calendar-query xmlns:D="DAV:" xmlns:C="urn:ietf:params:xml:ns:caldav"><D:prop><D:getetag/></D:prop><C:filter>'
            . '<C:comp-filter name="VCALENDAR"><C:comp-filter name="VTODO"/></C:comp-filter></C:filter></C:calendar-query>';

        $response = $this->dav('REPORT', $this->calendar(), $query, ['Depth' => '1']);

        self::assertSame(207, $response->getStatusCode());
        self::assertStringNotContainsString('.ics', (string) $response->getBody());
    }

    public function testIgnoresAlerts(): void
    {
        $ics = "BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nUID:r1\r\nSUMMARY:Buy milk\r\nDTSTART;VALUE=DATE:20261201\r\n"
            . "BEGIN:VALARM\r\nACTION:DISPLAY\r\nTRIGGER:-PT15M\r\nEND:VALARM\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n";

        self::assertSame(204, $this->dav('PUT', $this->calendar() . 'r1.ics', $ics)->getStatusCode());
        self::assertStringNotContainsString('VALARM', (string) $this->dav('GET', $this->calendar() . 'r1.ics')->getBody());
    }

    public function testShowsAndChangesTheNotes(): void
    {
        $this->push([
            ['b1', 'block', ['page' => 'r1', 'parent' => null, 'position' => 'V', 'kind' => 'paragraph', 'props' => new \stdClass(), 'content' => [['type' => 'text', 'text' => 'Oat milk', 'styles' => new \stdClass()]], 'links' => []]],
            ['b2', 'block', ['page' => 'r1', 'parent' => null, 'position' => 'W', 'kind' => 'bulletListItem', 'props' => new \stdClass(), 'content' => [['type' => 'text', 'text' => 'Two litres', 'styles' => new \stdClass()]], 'links' => []]],
        ]);
        $ics = (string) $this->dav('GET', $this->calendar() . 'r1.ics')->getBody();
        self::assertStringContainsString("DESCRIPTION:Status: Open\\n\\nOat milk\\n- Two litres\r\n", $ics);

        $changed = str_replace('DESCRIPTION:Status: Open\\n\\nOat milk\\n- Two litres', 'DESCRIPTION:Status: Open\\n\\nOat milk\\n- Three litres\\n[ ] Ask Anna', $ics);
        $response = $this->dav('PUT', $this->calendar() . 'r1.ics', $changed);

        self::assertSame(204, $response->getStatusCode(), (string) $response->getBody());
        self::assertSame([['type' => 'text', 'text' => 'Three litres', 'styles' => []]], $this->fields('b2')['content']);
        self::assertSame([['type' => 'text', 'text' => 'Oat milk', 'styles' => []]], $this->fields('b1')['content']);
        $new = $this->column("SELECT fields FROM records WHERE type = 'block' AND id NOT IN ('b1', 'b2')");
        self::assertCount(1, $new);
        self::assertIsString($new[0]);
        self::assertStringContainsString('"kind":"checkListItem"', $new[0]);
        self::assertStringContainsString('"page":"r1"', $new[0]);
        self::assertStringContainsString("- Three litres\\n[ ] Ask Anna\r\n", (string) $this->dav('GET', $this->calendar() . 'r1.ics')->getBody());
    }

    private static function ics(string $uid, string $summary, string $start): string
    {
        return "BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Example//CalDAV client 1.0//EN\r\nBEGIN:VEVENT\r\nUID:{$uid}\r\n"
            . "DTSTAMP:20261201T080000Z\r\nSUMMARY:{$summary}\r\n{$start}\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n";
    }
}
