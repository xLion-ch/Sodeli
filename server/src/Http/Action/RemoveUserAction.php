<?php

declare(strict_types=1);

namespace Sodeli\Http\Action;

use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Sodeli\Account\UserRemoval;
use Sodeli\Http\ClientError;
use Sodeli\Http\FreshConfirmation;
use Sodeli\Http\Middleware\AuthenticateMiddleware;

/**
 * DELETE /api/admin/users/{id}: takes an account off the server (Account\UserRemoval): its spaces no one else is a
 * member of go, the shared ones stay with their other members. 204. Needs a fresh confirmation (403
 * "confirm-needed"). 404 for no such account, 409 "self" for the admin's own.
 */
final readonly class RemoveUserAction
{
    public function __construct(
        private UserRemoval $removal,
        private FreshConfirmation $confirmation,
    ) {}

    /** @param array{id: string} $args */
    public function __invoke(ServerRequestInterface $request, ResponseInterface $response, array $args): ResponseInterface
    {
        $id = (int) $args['id'];
        if ($id === AuthenticateMiddleware::user($request)->id) {
            throw new ClientError($request, 409, 'self');
        }
        $this->confirmation->require($request);
        if (!$this->removal->remove($id)) {
            throw new ClientError($request, 404, 'not-found');
        }

        return $response->withStatus(204);
    }
}
