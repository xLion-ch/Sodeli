<?php

declare(strict_types=1);

namespace Sodeli\Http\Action;

use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Sodeli\CalDav\Dav;

/**
 * /.well-known/caldav (RFC 6764), and a PROPFIND of the server's root: where CalDAV is, for calendar apps to find it
 * from the server's address alone.
 */
final readonly class CalDavWellKnownAction
{
    public function __invoke(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        return $response->withStatus(301)->withHeader('Location', Dav::ROOT);
    }
}
