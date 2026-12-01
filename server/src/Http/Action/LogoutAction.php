<?php

declare(strict_types=1);

namespace Sodeli\Http\Action;

use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Sodeli\Account\Devices;
use Sodeli\Http\Middleware\AuthenticateMiddleware;

/**
 * POST /api/auth/logout: forgets this device, so its token no longer works.
 */
final readonly class LogoutAction
{
    public function __construct(private Devices $devices) {}

    public function __invoke(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        $this->devices->delete(AuthenticateMiddleware::deviceId($request));

        return $response->withStatus(204);
    }
}
