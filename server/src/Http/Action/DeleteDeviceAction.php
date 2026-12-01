<?php

declare(strict_types=1);

namespace Sodeli\Http\Action;

use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Sodeli\Account\Devices;
use Sodeli\Http\ClientError;
use Sodeli\Http\Middleware\AuthenticateMiddleware;

/**
 * DELETE /api/devices/{id}: revokes one of the user's devices, whose token then stops working. It logs that device
 * out the next time it reaches the server. 404 for a device that isn't the user's.
 */
final readonly class DeleteDeviceAction
{
    public function __construct(private Devices $devices) {}

    /** @param array{id: string} $args */
    public function __invoke(ServerRequestInterface $request, ResponseInterface $response, array $args): ResponseInterface
    {
        $user = AuthenticateMiddleware::user($request);
        if (!$this->devices->deleteForUser($user->id, (int) $args['id'])) {
            throw new ClientError($request, 404, 'not-found');
        }

        return $response->withStatus(204);
    }
}
