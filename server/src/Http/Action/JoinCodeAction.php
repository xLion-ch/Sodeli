<?php

declare(strict_types=1);

namespace Sodeli\Http\Action;

use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Sodeli\Account\Invitations;
use Sodeli\Account\Limit;
use Sodeli\Account\Throttle;
use Sodeli\Http\ClientAddress;
use Sodeli\Http\ClientError;
use Sodeli\Http\Input;
use Sodeli\Mail\Emails;
use Sodeli\Mail\Language;
use Sodeli\Mail\Mailer;

/**
 * POST /api/join/{token}/code {email}: emails a code to the address an invitation's account is to have, which
 * JoinAction then takes with it, and answers 204. A newer code replaces the last. 404 "invitation-invalid"; 404
 * "mail-off" where the server sends no emails; 409 "not-needed" for an invitation that names its address; 502
 * "mail-failed" when the email couldn't be sent.
 *
 * Requests count by address (MAX_PER_ADDRESS) and by invitation (MAX_PER_INVITATION) in Throttle's window, then 429,
 * so that nobody floods an inbox.
 */
final readonly class JoinCodeAction
{
    public const int MAX_PER_ADDRESS = 10;
    public const int MAX_PER_INVITATION = 5;

    public function __construct(
        private Invitations $invitations,
        private Throttle $throttle,
        private Mailer $mailer,
    ) {}

    /** @param array{token: string} $args */
    public function __invoke(ServerRequestInterface $request, ResponseInterface $response, array $args): ResponseInterface
    {
        $invitation = $this->invitations->findOpen($args['token']) ?? throw new ClientError($request, 404, 'invitation-invalid');
        if (!$this->mailer->enabled()) {
            throw new ClientError($request, 404, 'mail-off');
        }
        if ($invitation['email'] !== null) {
            throw new ClientError($request, 409, 'not-needed');
        }
        $email = Input::of($request)->email('email');
        $limits = [
            new Limit('join-code-address:' . ClientAddress::of($request), self::MAX_PER_ADDRESS),
            new Limit("join-code-invitation:{$invitation['id']}", self::MAX_PER_INVITATION),
        ];
        if ($this->throttle->attempt($limits) === null) {
            throw new ClientError($request, 429, 'too-many-attempts');
        }
        $code = $this->invitations->createCode($invitation['id'], $email);
        if (!$this->mailer->send(Emails::joinCode(Language::fromHeader($request->getHeaderLine('Accept-Language')), $email, $code, Invitations::CODE_MINUTES))) {
            throw new ClientError($request, 502, 'mail-failed');
        }

        return $response->withStatus(204);
    }
}
