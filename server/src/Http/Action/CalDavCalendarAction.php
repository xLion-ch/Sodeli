<?php

declare(strict_types=1);

namespace Sodeli\Http\Action;

use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Sodeli\CalDav\Dav;
use Sodeli\CalDav\Event;
use Sodeli\CalDav\Events;
use Sodeli\CalDav\Properties;
use Sodeli\CalDav\Store;
use Sodeli\CalDav\Xml;

/**
 * A calendar, /caldav/calendars/{space}.{id}/:
 *
 * - OPTIONS
 * - PROPFIND: its properties, with Depth 1 its events' too (their ETags, for clients to see what changed)
 * - REPORT calendar-multiget: the events of the hrefs given, with their iCalendar text; 404 for those that aren't
 * - REPORT calendar-query: its events, those that overlap the time range given if one is; none for to-dos
 * - PROPPATCH: refused property by property, as the app sets a calendar up
 *
 * 404 for a calendar that isn't the account's, or whose database is gone.
 */
final readonly class CalDavCalendarAction
{
    public function __construct(
        private Store $store,
        private Events $events,
    ) {}

    /** @param array{calendar: string} $args */
    public function __invoke(ServerRequestInterface $request, ResponseInterface $response, array $args): ResponseInterface
    {
        if ($request->getMethod() === 'OPTIONS') {
            return Dav::options($response, 'OPTIONS, PROPFIND, PROPPATCH, REPORT');
        }
        $user = Dav::user($request);
        $found = $this->store->calendar($user->id, $args['calendar']);
        if ($found === null) {
            return Dav::status($response, 404);
        }
        ['calendar' => $calendar, 'role' => $role] = $found;
        $document = Xml::parse((string) $request->getBody());
        $requested = Xml::requested($document);
        $href = Dav::calendarHref($calendar);
        $xml = new Xml();

        switch ($request->getMethod()) {
            case 'PROPFIND':
                $order = 1;
                foreach ($this->store->calendars($user->id) as $index => $candidate) {
                    if ($candidate['calendar']->key() === $calendar->key()) {
                        $order = $index + 1;
                    }
                }
                $database = $this->store->database($calendar);
                $xml->add($href, Properties::calendar($user, $calendar, $role->canWrite(), $this->store->ctag($calendar), $order, $database->title ?? ''), $requested);
                if (Dav::depth($request) === 1) {
                    foreach ($this->events->of($calendar) as $event) {
                        $xml->add(Dav::eventHref($calendar, $event->uid), Properties::event($event, false), $requested);
                    }
                }

                return Dav::multistatus($response, $xml);
            case 'PROPPATCH':
                $names = [];
                foreach ($document === null ? [] : Xml::elements($document, Xml::DAV, 'prop') as $prop) {
                    foreach ($prop->childNodes as $property) {
                        if ($property instanceof \DOMElement) {
                            $names[] = Xml::name($property);
                        }
                    }
                }
                $xml->refuse($href, $names);

                return Dav::multistatus($response, $xml);
            case 'REPORT':
                $report = $document?->documentElement === null ? '' : Xml::name($document->documentElement);
                $withData = $requested === null || in_array('{' . Xml::CALDAV . '}calendar-data', $requested, true);
                if ($document !== null && $report === '{' . Xml::CALDAV . '}calendar-multiget') {
                    foreach (Xml::elements($document, Xml::DAV, 'href') as $element) {
                        $wanted = Dav::parseEventHref($element->textContent);
                        $event = $wanted === null || $wanted['calendar'] !== $calendar->key() ? null : $this->events->find($calendar, $wanted['row']);
                        if ($event === null) {
                            $xml->missing(trim((string) parse_url(trim($element->textContent), PHP_URL_PATH)));
                        } else {
                            $xml->add(Dav::eventHref($calendar, $event->uid), Properties::event($event, $withData), $requested);
                        }
                    }

                    return Dav::multistatus($response, $xml);
                }
                if ($document !== null && $report === '{' . Xml::CALDAV . '}calendar-query') {
                    $range = Xml::elements($document, Xml::CALDAV, 'time-range')[0] ?? null;
                    // Only events are here: a query for to-dos, journals or free time finds nothing.
                    foreach (Xml::elements($document, Xml::CALDAV, 'comp-filter') as $filter) {
                        if (!in_array(strtoupper($filter->getAttribute('name')), ['VCALENDAR', 'VEVENT'], true)) {
                            return Dav::multistatus($response, $xml);
                        }
                    }
                    foreach ($this->events->of($calendar) as $event) {
                        if ($range === null || self::overlaps($event, $range->getAttribute('start'), $range->getAttribute('end'))) {
                            $xml->add(Dav::eventHref($calendar, $event->uid), Properties::event($event, $withData), $requested);
                        }
                    }

                    return Dav::multistatus($response, $xml);
                }

                return Dav::status($response, 403);
            default:
                return Dav::status($response, 405);
        }
    }

    /** Whether an event overlaps a time-range's start and end (UTC, "" for open), as RFC 4791 9.9 has it. */
    private static function overlaps(Event $event, string $start, string $end): bool
    {
        [[, $from], [, $to]] = Event::dateLines($event->date);
        $instant = static fn(string $value): int => (int) strtotime(strlen($value) === 8 ? $value . 'T000000Z' : $value);

        return ($start === '' || $instant($to) > $instant($start)) && ($end === '' || $instant($from) < $instant($end));
    }
}
