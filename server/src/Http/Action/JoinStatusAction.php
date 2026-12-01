<?php

declare(strict_types=1);

namespace Sodeli\Http\Action;

use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Sodeli\Account\Invitations;
use Sodeli\Http\ClientError;
use Sodeli\Http\Json;

/**
 * GET /api/join/{token}: whether an invitation link still holds, {invitedBy}, else 404 "invitation-invalid" (used,
 * withdrawn, expired, or never made).
 */
final readonly class JoinStatusAction
{
    public function __construct(private Invitations $invitations) {}

    /** @param array{token: string} $args */
    public function __invoke(ServerRequestInterface $request, ResponseInterface $response, array $args): ResponseInterface
    {
        $invitation = $this->invitations->findOpen($args['token']);
        if ($invitation === null) {
            throw new ClientError($request, 404, 'invitation-invalid');
        }

        return Json::respond($response, ['invitedBy' => $invitation['invitedBy']]);
    }
}
