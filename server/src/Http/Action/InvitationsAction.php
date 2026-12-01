<?php

declare(strict_types=1);

namespace Sodeli\Http\Action;

use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Sodeli\Account\Invitations;
use Sodeli\Http\Json;

/**
 * GET /api/invitations, the admin's: the open invitations, {invitations: [{id, note, createdAt, expiresAt}]}. Their
 * links aren't kept, so they show only once, as they're made.
 */
final readonly class InvitationsAction
{
    public function __construct(private Invitations $invitations) {}

    public function __invoke(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        return Json::respond($response, ['invitations' => $this->invitations->listOpen()]);
    }
}
