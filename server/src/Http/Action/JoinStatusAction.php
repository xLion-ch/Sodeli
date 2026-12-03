<?php

declare(strict_types=1);

namespace Sodeli\Http\Action;

use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Sodeli\Account\Invitations;
use Sodeli\Http\ClientError;
use Sodeli\Http\Json;
use Sodeli\Mail\Mailer;

/**
 * GET /api/join/{token}: whether an invitation link still holds, {invitedBy, email, confirm}, else 404
 * "invitation-invalid" (used, withdrawn, expired, or never made). `email` is the address it was emailed to, which alone
 * may join with it, else null; `confirm` says that the address must be confirmed by a code (JoinCodeAction), as where
 * the server sends emails and the invitation names none.
 */
final readonly class JoinStatusAction
{
    public function __construct(
        private Invitations $invitations,
        private Mailer $mailer,
    ) {}

    /** @param array{token: string} $args */
    public function __invoke(ServerRequestInterface $request, ResponseInterface $response, array $args): ResponseInterface
    {
        $invitation = $this->invitations->findOpen($args['token']);
        if ($invitation === null) {
            throw new ClientError($request, 404, 'invitation-invalid');
        }

        return Json::respond($response, [
            'invitedBy' => $invitation['invitedBy'],
            'email' => $invitation['email'],
            'confirm' => $invitation['email'] === null && $this->mailer->enabled(),
        ]);
    }
}
