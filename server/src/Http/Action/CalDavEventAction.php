<?php

declare(strict_types=1);

namespace Sodeli\Http\Action;

use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Sodeli\CalDav\Dav;
use Sodeli\CalDav\DavError;
use Sodeli\CalDav\Events;
use Sodeli\CalDav\EventWrites;
use Sodeli\CalDav\Properties;
use Sodeli\CalDav\Store;
use Sodeli\CalDav\Xml;

/**
 * An event, /caldav/calendars/{space}.{id}/{row}.ics, or any other name a client gave an event it made (Dav::rowId()):
 *
 * - OPTIONS
 * - GET, HEAD: its iCalendar text, with its ETag
 * - PROPFIND: its properties
 * - PUT, with If-Match or If-None-Match: writes it to its row, a new one for an event made there (EventWrites); 201
 *   for one made, 204 for one changed; 412 when the ETag doesn't match, 403 for a reader or a recurring event, 415
 *   for what isn't an event. No ETag in the answer: the event as stored may read differently, so the client
 *   fetches it again.
 * - DELETE, with If-Match: its row into the trash; ignored for a row that isn't an event of the calendar
 * - MOVE, to another of the account's calendars (Destination): the same row, with that calendar's values
 *
 * 404 for a calendar that isn't the account's, and for reading a row that isn't an event of it.
 */
final readonly class CalDavEventAction
{
    public function __construct(
        private Store $store,
        private Events $events,
        private EventWrites $writes,
    ) {}

    /** @param array{calendar: string, event: string} $args */
    public function __invoke(ServerRequestInterface $request, ResponseInterface $response, array $args): ResponseInterface
    {
        if ($request->getMethod() === 'OPTIONS') {
            return Dav::options($response, 'OPTIONS, GET, HEAD, PROPFIND, PUT, DELETE, MOVE');
        }
        $user = Dav::user($request);
        $found = $this->store->calendar($user->id, $args['calendar']);
        $rowId = Dav::rowId($args['event']);
        if ($found === null || $rowId === null) {
            return Dav::status($response, 404);
        }
        ['calendar' => $calendar, 'role' => $role] = $found;

        try {
            switch ($request->getMethod()) {
                case 'PUT':
                    $status = $this->writes->put(
                        $calendar,
                        $role,
                        $rowId,
                        (string) $request->getBody(),
                        $request->getHeaderLine('If-Match'),
                        $request->getHeaderLine('If-None-Match'),
                        $user->id,
                        Dav::deviceId($request),
                    );

                    return Dav::status($response, $status);
                case 'MOVE':
                    $destination = Dav::parseEventHref($request->getHeaderLine('Destination'));
                    $to = $destination === null ? null : $this->store->calendar($user->id, $destination['calendar']);
                    if ($to === null) {
                        return Dav::status($response, 403);
                    }
                    $status = $this->writes->move($calendar, $role, $to['calendar'], $to['role'], $rowId, $user->id, Dav::deviceId($request));

                    return Dav::status($response, $status);
                case 'DELETE':
                    $this->writes->delete($calendar, $role, $rowId, $request->getHeaderLine('If-Match'), $user->id, Dav::deviceId($request));

                    return Dav::status($response, 204);
            }
        } catch (DavError $error) {
            return Dav::status($response, $error->status);
        }

        $event = $this->events->find($calendar, $rowId);
        if ($event === null) {
            return Dav::status($response, 404);
        }
        if ($request->getMethod() === 'PROPFIND') {
            $xml = new Xml();
            $xml->add(Dav::eventHref($calendar, $rowId), Properties::event($event, false), Xml::requested(Xml::parse((string) $request->getBody())));

            return Dav::multistatus($response, $xml);
        }
        if ($request->getMethod() === 'GET') {
            $response->getBody()->write($event->ics());
        }

        return $response
            ->withHeader('Content-Type', 'text/calendar; charset=utf-8')
            ->withHeader('ETag', $event->etag());
    }
}
