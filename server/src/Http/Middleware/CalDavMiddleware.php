<?php

declare(strict_types=1);

namespace Sodeli\Http\Middleware;

use Psr\Http\Message\ResponseFactoryInterface;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Server\MiddlewareInterface;
use Psr\Http\Server\RequestHandlerInterface;
use Sodeli\CalDav\BasicAuth;
use Sodeli\CalDav\Dav;

/**
 * For CalDAV: Basic Auth with the account's email address and a calendar password (BasicAuth), which puts the account
 * and the password's device on the request as the attributes "user" and "deviceId". Else 401 with the challenge that
 * makes a calendar app ask for them. OPTIONS needs no login.
 */
final readonly class CalDavMiddleware implements MiddlewareInterface
{
    public function __construct(
        private BasicAuth $auth,
        private ResponseFactoryInterface $responses,
    ) {}

    public function process(ServerRequestInterface $request, RequestHandlerInterface $handler): ResponseInterface
    {
        if ($request->getMethod() === 'OPTIONS') {
            return $handler->handle($request);
        }
        $found = $this->auth->authenticate($request);
        if ($found === null) {
            return $this->responses->createResponse(401)
                ->withHeader('WWW-Authenticate', 'Basic realm="Sodeli", charset="UTF-8"')
                ->withHeader('DAV', Dav::COMPLIANCE);
        }

        return $handler->handle($request->withAttribute('user', $found['user'])->withAttribute('deviceId', $found['deviceId']))
            ->withHeader('DAV', Dav::COMPLIANCE);
    }
}
