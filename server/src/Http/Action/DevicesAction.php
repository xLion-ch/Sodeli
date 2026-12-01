<?php

declare(strict_types=1);

namespace Sodeli\Http\Action;

use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Sodeli\Account\Devices;
use Sodeli\Http\Json;
use Sodeli\Http\Middleware\AuthenticateMiddleware;

/**
 * GET /api/devices: the user's devices, {devices: [{id, name, createdAt, lastSeenAt, current}]}, the most recently
 * seen first.
 */
final readonly class DevicesAction
{
    public function __construct(private Devices $devices) {}

    public function __invoke(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        $current = AuthenticateMiddleware::deviceId($request);
        $devices = array_map(
            static fn(array $device): array => $device + ['current' => $device['id'] === $current],
            $this->devices->listForUser(AuthenticateMiddleware::user($request)->id),
        );

        return Json::respond($response, ['devices' => $devices]);
    }
}
