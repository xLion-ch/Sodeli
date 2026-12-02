<?php

declare(strict_types=1);

namespace Sodeli\Http\Action;

use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Sodeli\CalDav\Dav;
use Sodeli\CalDav\Properties;
use Sodeli\CalDav\Store;
use Sodeli\CalDav\Xml;

/**
 * CalDAV's collections above the calendars, for discovery: the root (/caldav/), the account's principal
 * (/caldav/principal/) and its calendar home (/caldav/calendars/), whose members are the calendars of every space the
 * account is a member of. OPTIONS, and PROPFIND with Depth 0 or 1.
 */
final readonly class CalDavCollectionAction
{
    public function __construct(private Store $store) {}

    public function __invoke(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        if ($request->getMethod() === 'OPTIONS') {
            return Dav::options($response, 'OPTIONS, PROPFIND');
        }
        $user = Dav::user($request);
        $requested = Xml::requested(Xml::parse((string) $request->getBody()));
        $depth = Dav::depth($request);
        $path = rtrim($request->getUri()->getPath(), '/') . '/';
        $xml = new Xml();
        if ($path === Dav::PRINCIPAL) {
            $xml->add(Dav::PRINCIPAL, Properties::principal($user), $requested);
        } elseif ($path === Dav::HOME) {
            $xml->add(Dav::HOME, Properties::home($user), $requested);
            if ($depth === 1) {
                foreach ($this->store->calendars($user->id) as $order => ['calendar' => $calendar, 'role' => $role]) {
                    $database = $this->store->database($calendar);
                    $xml->add(
                        Dav::calendarHref($calendar),
                        Properties::calendar($user, $calendar, $role->canWrite(), $this->store->ctag($calendar), $order + 1, $database->title ?? ''),
                        $requested,
                    );
                }
            }
        } else {
            $xml->add(Dav::ROOT, Properties::root($user), $requested);
            if ($depth === 1) {
                $xml->add(Dav::PRINCIPAL, Properties::principal($user), $requested);
                $xml->add(Dav::HOME, Properties::home($user), $requested);
            }
        }

        return Dav::multistatus($response, $xml);
    }
}
