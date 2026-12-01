<?php

declare(strict_types=1);

namespace Sodeli\Http\Action;

use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Sodeli\Account\Invitations;
use Sodeli\Http\ClientError;

/**
 * DELETE /api/invitations/{id}, the admin's: withdraws an open invitation, whose link then leads nowhere.
 */
final readonly class DeleteInvitationAction
{
    public function __construct(private Invitations $invitations) {}

    /** @param array{id: string} $args */
    public function __invoke(ServerRequestInterface $request, ResponseInterface $response, array $args): ResponseInterface
    {
        if (!$this->invitations->delete((int) $args['id'])) {
            throw new ClientError($request, 404, 'not-found');
        }

        return $response->withStatus(204);
    }
}
