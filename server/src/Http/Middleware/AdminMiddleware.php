<?php

declare(strict_types=1);

namespace Sodeli\Http\Middleware;

use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Server\MiddlewareInterface;
use Psr\Http\Server\RequestHandlerInterface;
use Sodeli\Http\ClientError;

/**
 * For the routes only the admin may use, inside AuthenticateMiddleware: else 403 "forbidden".
 */
final readonly class AdminMiddleware implements MiddlewareInterface
{
    public function process(ServerRequestInterface $request, RequestHandlerInterface $handler): ResponseInterface
    {
        if (!AuthenticateMiddleware::user($request)->isAdmin) {
            throw new ClientError($request, 403, 'forbidden');
        }

        return $handler->handle($request);
    }
}
