<?php

declare(strict_types=1);

namespace Sodeli\Http\Action;

use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Sodeli\Account\Invitations;
use Sodeli\Http\ClientError;
use Sodeli\Http\Input;
use Sodeli\Http\Json;
use Sodeli\Http\Middleware\AuthenticateMiddleware;
use Sodeli\Mail\Emails;
use Sodeli\Mail\Language;
use Sodeli\Mail\Mailer;

/**
 * POST /api/invitations {note?, email?}, the admin's: a new one-time link, {id, url, emailed}, on this server's own
 * address, which the desktop app couldn't know. With an email address, the link is emailed there too, in the admin's
 * language (the request's), and `emailed` says whether it went: the link is the admin's to pass on either way, and
 * makes an account with that address alone (JoinAction). 422
 * "mail-off" for an address while config.php sends no emails.
 */
final readonly class CreateInvitationAction
{
    public function __construct(
        private Invitations $invitations,
        private Mailer $mailer,
    ) {}

    public function __invoke(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        $input = Input::of($request);
        $note = $input->optionalString('note', 100);
        $email = $input->optionalString('email', 254) === null ? null : $input->email('email');
        if ($email !== null && !$this->mailer->enabled()) {
            throw new ClientError($request, 422, 'mail-off', 'email');
        }
        $admin = AuthenticateMiddleware::user($request);
        // Without a note, the address names it in the list of open invitations.
        $invitation = $this->invitations->create($admin->id, $note ?? ($email === null ? null : mb_substr($email, 0, 100)), $email);
        $uri = $request->getUri();
        $origin = $uri->getScheme() . '://' . $uri->getAuthority();
        $url = "{$origin}/join/{$invitation['token']}";
        $emailed = $email !== null && $this->mailer->send(Emails::invitation(
            Language::fromHeader($request->getHeaderLine('Accept-Language')),
            $email,
            $admin->name,
            $uri->getHost(),
            $url,
            Invitations::VALID_DAYS,
        ));

        return Json::respond($response, ['id' => $invitation['id'], 'url' => $url, 'emailed' => $emailed], 201);
    }
}
