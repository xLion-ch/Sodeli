<?php

declare(strict_types=1);

namespace Sodeli\CalDav;

use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Sodeli\Account\User;

/**
 * CalDAV's addresses and answers. Everything is under /caldav/: the root, the account's principal, its calendar home,
 * and in it each calendar ("<space>.<id>") with its events ("<row>.ics"). The addresses are the same for every account,
 * which the calendar password tells apart.
 */
final class Dav
{
    public const string ROOT = '/caldav/';
    public const string PRINCIPAL = '/caldav/principal/';
    public const string HOME = '/caldav/calendars/';

    /** What OPTIONS and every answer say this server speaks. */
    public const string COMPLIANCE = '1, 3, calendar-access';

    public static function calendarHref(Calendar $calendar): string
    {
        return self::HOME . $calendar->key() . '/';
    }

    public static function eventHref(Calendar $calendar, string $rowId): string
    {
        return self::calendarHref($calendar) . $rowId . '.ics';
    }

    /**
     * The calendar's key and the event's row of an href, as a client sends it: a path or a URL, percent-encoded or not.
     *
     * @return array{calendar: string, row: string}|null
     */
    public static function parseEventHref(string $href): ?array
    {
        $path = rawurldecode((string) parse_url(trim($href), PHP_URL_PATH));
        if (preg_match('#^' . preg_quote(self::HOME, '#') . '([^/]+)/([^/]+)$#', $path, $match) !== 1) {
            return null;
        }
        $row = self::rowId($match[2]);

        return $row === null ? null : ['calendar' => $match[1], 'row' => $row];
    }

    /**
     * The row an event's name in its calendar stands for: the name without ".ics", when it can be a record's id, as
     * the server's own names ("<row>.ics") always are. A client that names an event it makes otherwise (any
     * characters, any length) gets a row whose id is made from the name, the same every time, so that the name keeps
     * finding it; the server lists it by the row's own name from then on.
     */
    public static function rowId(string $name): ?string
    {
        if ($name === '' || strlen($name) > 255 || !mb_check_encoding($name, 'UTF-8')) {
            return null;
        }
        $base = str_ends_with(strtolower($name), '.ics') ? substr($name, 0, -4) : $name;
        if (preg_match('/^[A-Za-z0-9_-]{1,64}$/', $base) === 1) {
            return $base;
        }

        return substr(rtrim(strtr(base64_encode(hash('sha256', $name, true)), '+/', '-_'), '='), 0, 22);
    }

    /** The logged-in account of a request that passed CalDavMiddleware. */
    public static function user(ServerRequestInterface $request): User
    {
        $user = $request->getAttribute('user');

        return $user instanceof User ? $user : throw new \LogicException('The route has no CalDavMiddleware');
    }

    /** The calendar password's device of a request that passed CalDavMiddleware. */
    public static function deviceId(ServerRequestInterface $request): int
    {
        $id = $request->getAttribute('deviceId');

        return is_int($id) ? $id : throw new \LogicException('The route has no CalDavMiddleware');
    }

    /** 0 or 1: a PROPFIND's Depth, "infinity" taken as 1. */
    public static function depth(ServerRequestInterface $request): int
    {
        return trim($request->getHeaderLine('Depth')) === '0' ? 0 : 1;
    }

    public static function multistatus(ResponseInterface $response, Xml $xml): ResponseInterface
    {
        $response->getBody()->write($xml->xml());

        return $response->withStatus(207)->withHeader('Content-Type', 'application/xml; charset=utf-8');
    }

    /** OPTIONS: what a resource allows. */
    public static function options(ResponseInterface $response, string $allow): ResponseInterface
    {
        return $response->withHeader('Allow', $allow)->withHeader('DAV', self::COMPLIANCE);
    }

    /** An answer without a body. */
    public static function status(ResponseInterface $response, int $status): ResponseInterface
    {
        return $response->withStatus($status);
    }

    /**
     * The privileges a role has on a calendar, as current-user-privilege-set lists them: readers read, owners and
     * editors also write events (not the calendar's properties, which only the app changes).
     *
     * @return list<array{0: string, 1: list<array{0: string}>}>
     */
    public static function privileges(bool $canWrite): array
    {
        $names = ['read', 'read-current-user-privilege-set'];
        if ($canWrite) {
            array_push($names, 'write', 'write-content', 'bind', 'unbind');
        }

        return array_map(static fn(string $name): array => ['{DAV:}privilege', [['{DAV:}' . $name]]], $names);
    }
}
