<?php

declare(strict_types=1);

namespace Sodeli\Tests\CalDav;

final class CalDavTest extends CalDavTestCase
{
    public function testWellKnownLeadsToCalDav(): void
    {
        $response = $this->request('PROPFIND', '/.well-known/caldav');

        self::assertSame(301, $response->getStatusCode());
        self::assertSame('/caldav/', $response->getHeaderLine('Location'));
    }

    public function testAsksForACalendarPassword(): void
    {
        $response = $this->request('PROPFIND', '/caldav/', ['Depth' => '0']);

        self::assertSame(401, $response->getStatusCode());
        self::assertStringStartsWith('Basic realm="Sodeli"', $response->getHeaderLine('WWW-Authenticate'));
        self::assertSame(401, $this->dav('PROPFIND', '/caldav/', password: 'a long password')->getStatusCode());
        self::assertSame(401, $this->request('PROPFIND', '/caldav/', ['Authorization' => "Bearer {$this->token}"])->getStatusCode());
    }

    public function testAnswersOptionsWithoutALogin(): void
    {
        $response = $this->request('OPTIONS', '/caldav/');

        self::assertSame(200, $response->getStatusCode());
        self::assertStringContainsString('calendar-access', $response->getHeaderLine('DAV'));
    }

    public function testFindsThePrincipalAndTheCalendars(): void
    {
        $principal = self::xml($this->dav('PROPFIND', '/caldav/', '<propfind xmlns="DAV:"><prop><current-user-principal/></prop></propfind>', ['Depth' => '0']));
        self::assertSame(['/caldav/principal/'], self::texts($principal, '//d:current-user-principal/d:href'));

        $home = self::xml($this->dav('PROPFIND', '/caldav/principal/', '<propfind xmlns="DAV:" xmlns:C="urn:ietf:params:xml:ns:caldav"><prop><C:calendar-home-set/><C:calendar-user-address-set/><displayname/><C:schedule-inbox-URL/></prop></propfind>', ['Depth' => '0']));
        self::assertSame(['/caldav/calendars/'], self::texts($home, '//c:calendar-home-set/d:href'));
        self::assertSame(['mailto:admin@example.com'], self::texts($home, '//c:calendar-user-address-set/d:href'));
        self::assertSame(['HTTP/1.1 404 Not Found'], self::texts($home, '//d:propstat[d:prop/c:schedule-inbox-URL]/d:status'));

        $response = $this->dav('PROPFIND', '/caldav/calendars/', '<propfind xmlns="DAV:" xmlns:CS="http://calendarserver.org/ns/" xmlns:A="http://apple.com/ns/ical/" xmlns:C="urn:ietf:params:xml:ns:caldav"><prop><resourcetype/><displayname/><CS:getctag/><A:calendar-color/><current-user-privilege-set/><C:supported-calendar-component-set/></prop></propfind>', ['Depth' => '1']);
        self::assertSame(207, $response->getStatusCode());
        $calendars = self::xml($response);
        self::assertSame(['/caldav/calendars/', $this->calendar()], self::texts($calendars, '//d:response/d:href'));
        self::assertSame(['Open tasks'], self::texts($calendars, '//d:response[c:calendar or d:propstat/d:prop/d:resourcetype/c:calendar]//d:displayname'));
        self::assertSame(['#FA5252FF'], self::texts($calendars, '//d:propstat[d:status="HTTP/1.1 200 OK"]//a:calendar-color'));
        self::assertCount(1, self::texts($calendars, '//d:propstat[d:status="HTTP/1.1 200 OK"]//cs:getctag'));
        self::assertCount(1, self::texts($calendars, "//c:comp[@name='VEVENT']/@name"));
        self::assertCount(1, self::texts($calendars, '//d:response[d:href="' . $this->calendar() . '"]//d:privilege/d:write'));
    }

    public function testListsTheEventsWithTheirETags(): void
    {
        $response = $this->dav('PROPFIND', $this->calendar(), '<propfind xmlns="DAV:"><prop><getetag/><resourcetype/></prop></propfind>', ['Depth' => '1']);

        $xpath = self::xml($response);
        self::assertSame([$this->calendar(), $this->calendar() . 'r1.ics', $this->calendar() . 'r2.ics'], self::texts($xpath, '//d:response/d:href'));
        self::assertCount(2, self::texts($xpath, '//d:propstat[d:status="HTTP/1.1 200 OK"]//d:getetag'));
    }

    public function testGetsEventsByHrefAndByTime(): void
    {
        $multiget = '<C:calendar-multiget xmlns:D="DAV:" xmlns:C="urn:ietf:params:xml:ns:caldav"><D:prop><D:getetag/><C:calendar-data/></D:prop>'
            . '<D:href>' . $this->calendar() . 'r2.ics</D:href><D:href>' . $this->calendar() . 'r3.ics</D:href></C:calendar-multiget>';
        $xpath = self::xml($this->dav('REPORT', $this->calendar(), $multiget, ['Depth' => '1']));
        $data = self::texts($xpath, '//c:calendar-data');
        self::assertCount(1, $data);
        self::assertStringContainsString("SUMMARY:x Call Anna\r\n", $data[0]);
        self::assertStringContainsString("DTSTART:20261203T133000Z\r\n", $data[0]);
        self::assertSame(['HTTP/1.1 404 Not Found'], self::texts($xpath, '//d:response[d:href="' . $this->calendar() . 'r3.ics"]/d:status'));

        $query = '<C:calendar-query xmlns:D="DAV:" xmlns:C="urn:ietf:params:xml:ns:caldav"><D:prop><D:getetag/></D:prop><C:filter><C:comp-filter name="VCALENDAR">'
            . '<C:comp-filter name="VEVENT"><C:time-range start="20261202T000000Z" end="20261231T000000Z"/></C:comp-filter></C:comp-filter></C:filter></C:calendar-query>';
        self::assertSame([$this->calendar() . 'r2.ics'], self::texts(self::xml($this->dav('REPORT', $this->calendar(), $query, ['Depth' => '1'])), '//d:response/d:href'));
    }

    public function testGetsAnEvent(): void
    {
        $response = $this->dav('GET', $this->calendar() . 'r1.ics');

        self::assertSame(200, $response->getStatusCode());
        self::assertStringStartsWith('text/calendar', $response->getHeaderLine('Content-Type'));
        self::assertStringContainsString("UID:r1\r\nDTSTAMP:", (string) $response->getBody());
        self::assertSame('"' . sha1((string) $response->getBody()) . '"', $response->getHeaderLine('ETag'));
        self::assertSame(404, $this->dav('GET', $this->calendar() . 'r3.ics')->getStatusCode());
        self::assertSame(404, $this->dav('GET', "/caldav/calendars/{$this->space}.nothing/r1.ics")->getStatusCode());
    }

    public function testChangesARowFromItsEvent(): void
    {
        $etag = $this->dav('GET', $this->calendar() . 'r2.ics')->getHeaderLine('ETag');
        $ics = "BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nUID:r2\r\nSUMMARY:Call Anna back\r\n"
            . "DTSTART;TZID=Europe/Zurich:20261204T100000\r\nDTEND;TZID=Europe/Zurich:20261204T120000\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n";

        self::assertSame(412, $this->dav('PUT', $this->calendar() . 'r2.ics', $ics, ['If-Match' => '"stale"'])->getStatusCode());
        $response = $this->dav('PUT', $this->calendar() . 'r2.ics', $ics, ['If-Match' => $etag]);

        self::assertSame(204, $response->getStatusCode(), (string) $response->getBody());
        self::assertSame('', $response->getHeaderLine('ETag'));
        $fields = $this->fields('r2');
        self::assertSame('Call Anna back', $fields['title']);
        self::assertFalse($fields['v_done']);
        self::assertSame(['start' => '2026-12-04T10:00+01:00', 'end' => '2026-12-04T12:00+01:00'], $fields['v_due']);
        self::assertSame(['iPhone'], $this->column("SELECT d.name FROM changes c JOIN devices d ON d.id = c.device_id WHERE c.record_id = 'r2' ORDER BY c.seq DESC LIMIT 1"));
    }

    public function testRefusesRecurringEvents(): void
    {
        $ics = "BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nUID:r1\r\nSUMMARY:Every day\r\nDTSTART;VALUE=DATE:20261201\r\nRRULE:FREQ=DAILY\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n";

        self::assertSame(403, $this->dav('PUT', $this->calendar() . 'r1.ics', $ics)->getStatusCode());
        self::assertSame(415, $this->dav('PUT', $this->calendar() . 'r1.ics', 'not a calendar')->getStatusCode());
    }

    public function testDeletesARowIntoTheTrash(): void
    {
        $response = $this->dav('DELETE', $this->calendar() . 'r1.ics');

        self::assertSame(204, $response->getStatusCode());
        self::assertTrue($this->fields('r1')['deleted']);
        self::assertSame(404, $this->dav('GET', $this->calendar() . 'r1.ics')->getStatusCode());
    }

    public function testReadersCalendarsAreReadOnly(): void
    {
        // A personal space isn't shared: the tasks of a space of its own.
        $this->space = 'SharedSpaceAAAAAAAAAAA';
        $this->setUpTasks();
        $reader = $this->setUpUser($this->token, 'reader@example.com', 'Reader');
        self::assertSame(204, $this->request('POST', "/api/spaces/{$this->space}/members", ['Authorization' => "Bearer {$this->token}"], ['user' => $reader['id'], 'role' => 'reader'])->getStatusCode());
        $password = self::json($this->request('POST', '/api/calendar-passwords', ['Authorization' => "Bearer {$reader['token']}"], ['name' => 'Mac', 'password' => 'another long password']))['password'];
        self::assertIsString($password);
        $auth = ['Authorization' => 'Basic ' . base64_encode("reader@example.com:{$password}")];

        $xpath = self::xml($this->request('PROPFIND', '/caldav/calendars/', $auth + ['Depth' => '1'], body: '<propfind xmlns="DAV:"><prop><current-user-privilege-set/></prop></propfind>'));
        self::assertCount(0, self::texts($xpath, '//d:privilege/d:write'));
        self::assertCount(2, self::texts($xpath, '//d:privilege/d:read'));

        self::assertSame(403, $this->request('DELETE', $this->calendar() . 'r1.ics', $auth)->getStatusCode());
        self::assertArrayNotHasKey('deleted', $this->fields('r1'));
    }

    public function testACalendarGoesWithItsDatabase(): void
    {
        $this->push([['db', 'page', ['deleted' => true]]]);

        $xpath = self::xml($this->dav('PROPFIND', '/caldav/calendars/', '', ['Depth' => '1']));

        self::assertSame(['/caldav/calendars/'], self::texts($xpath, '//d:response/d:href'));
        self::assertSame(404, $this->dav('PROPFIND', $this->calendar(), '', ['Depth' => '0'])->getStatusCode());
    }
}
