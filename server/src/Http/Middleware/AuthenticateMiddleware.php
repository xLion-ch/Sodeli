<?php

declare(strict_types=1);

namespace Sodeli\Http\Middleware;

use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Server\MiddlewareInterface;
use Psr\Http\Server\RequestHandlerInterface;
use Sodeli\Account\Devices;
use Sodeli\Account\User;
use Sodeli\Account\Users;
use Sodeli\Http\ClientError;

/**
 * For the routes that need a login: the device's bearer token must name a device, whose user and id it puts on the
 * request as the attributes "user" and "deviceId". Else 401 "unauthenticated", which logs the app out.
 */
final readonly class AuthenticateMiddleware implements MiddlewareInterface
{
    public function __construct(
        private Devices $devices,
        private Users $users,
    ) {}

    public function process(ServerRequestInterface $request, RequestHandlerInterface $handler): ResponseInterface
    {
        $device = $this->devices->findByToken(self::bearer($request));
        $user = $device === null ? null : $this->users->find($device['userId']);
        if ($device === null || $user === null) {
            throw new ClientError($request, 401, 'unauthenticated');
        }
        $this->devices->touch($device['deviceId']);

        return $handler->handle($request->withAttribute('user', $user)->withAttribute('deviceId', $device['deviceId']));
    }

    /** The logged-in user of a request that passed this middleware. */
    public static function user(ServerRequestInterface $request): User
    {
        $user = $request->getAttribute('user');

        return $user instanceof User ? $user : throw new \LogicException('The route has no AuthenticateMiddleware');
    }

    /** The device of a request that passed this middleware. */
    public static function deviceId(ServerRequestInterface $request): int
    {
        $id = $request->getAttribute('deviceId');

        return is_int($id) ? $id : throw new \LogicException('The route has no AuthenticateMiddleware');
    }

    private static function bearer(ServerRequestInterface $request): string
    {
        $header = $request->getHeaderLine('Authorization');

        return str_starts_with($header, 'Bearer ') ? trim(substr($header, 7)) : '';
    }
}
