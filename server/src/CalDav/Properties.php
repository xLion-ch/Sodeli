<?php

declare(strict_types=1);

namespace Sodeli\CalDav;

use Sodeli\Account\User;

/**
 * The WebDAV properties of CalDAV's resources, by name, as Xml writes them: the subset calendar apps ask for and
 * act on. A calendar's CTag is its space's cursor; there's no sync token, so clients compare ETags.
 *
 * @phpstan-import-type Value from Xml
 */
final class Properties
{
    /** @return array<string, Value> */
    public static function root(User $user): array
    {
        return [
            '{DAV:}resourcetype' => [['{DAV:}collection']],
            '{DAV:}displayname' => 'Sodeli',
        ] + self::principalLinks();
    }

    /** @return array<string, Value> */
    public static function principal(User $user): array
    {
        return [
            '{DAV:}resourcetype' => [['{DAV:}collection'], ['{DAV:}principal']],
            '{DAV:}displayname' => $user->name,
            '{' . Xml::CALDAV . '}calendar-home-set' => [['{DAV:}href', Dav::HOME]],
            '{' . Xml::CALDAV . '}calendar-user-address-set' => [['{DAV:}href', 'mailto:' . $user->email]],
            '{' . Xml::CALENDARSERVER . '}email-address-set' => [['{' . Xml::CALENDARSERVER . '}email-address', $user->email]],
            '{DAV:}principal-collection-set' => [['{DAV:}href', Dav::ROOT]],
            '{DAV:}supported-report-set' => [],
        ] + self::principalLinks();
    }

    /** @return array<string, Value> */
    public static function home(User $user): array
    {
        return [
            '{DAV:}resourcetype' => [['{DAV:}collection']],
            '{DAV:}displayname' => $user->name,
            '{DAV:}owner' => [['{DAV:}href', Dav::PRINCIPAL]],
            '{DAV:}current-user-privilege-set' => Dav::privileges(false),
        ] + self::principalLinks();
    }

    /** @return array<string, Value> */
    public static function calendar(User $user, Calendar $calendar, bool $canWrite, string $ctag, int $order, string $description): array
    {
        $report = static fn(string $name): array => ['{DAV:}supported-report', [['{DAV:}report', [['{' . Xml::CALDAV . '}' . $name]]]]];

        return [
            '{DAV:}resourcetype' => [['{DAV:}collection'], ['{' . Xml::CALDAV . '}calendar']],
            '{DAV:}displayname' => $calendar->name,
            '{' . Xml::CALDAV . '}calendar-description' => $description,
            '{' . Xml::ICAL . '}calendar-color' => $calendar->hexColor(),
            '{' . Xml::ICAL . '}calendar-order' => (string) $order,
            '{' . Xml::CALENDARSERVER . '}getctag' => $ctag,
            '{' . Xml::CALDAV . '}supported-calendar-component-set' => [['{' . Xml::CALDAV . '}comp', null, ['name' => 'VEVENT']]],
            '{' . Xml::CALDAV . '}supported-calendar-data' => [['{' . Xml::CALDAV . '}calendar-data', null, ['content-type' => 'text/calendar', 'version' => '2.0']]],
            '{DAV:}supported-report-set' => [$report('calendar-multiget'), $report('calendar-query')],
            '{DAV:}current-user-privilege-set' => Dav::privileges($canWrite),
            '{DAV:}owner' => [['{DAV:}href', Dav::PRINCIPAL]],
        ] + self::principalLinks();
    }

    /** @return array<string, Value> */
    public static function event(Event $event, bool $withData): array
    {
        $properties = [
            '{DAV:}resourcetype' => null,
            '{DAV:}getetag' => $event->etag(),
            '{DAV:}getcontenttype' => 'text/calendar; charset=utf-8; component=vevent',
        ];
        if ($withData) {
            $properties['{' . Xml::CALDAV . '}calendar-data'] = $event->ics();
        }

        return $properties;
    }

    /** @return array<string, Value> */
    private static function principalLinks(): array
    {
        return [
            '{DAV:}current-user-principal' => [['{DAV:}href', Dav::PRINCIPAL]],
            '{DAV:}principal-URL' => [['{DAV:}href', Dav::PRINCIPAL]],
        ];
    }
}
