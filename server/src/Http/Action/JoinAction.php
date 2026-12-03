<?php

declare(strict_types=1);

namespace Sodeli\Http\Action;

use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Sodeli\Account\Devices;
use Sodeli\Account\EmailTaken;
use Sodeli\Account\Invitations;
use Sodeli\Account\Passwords;
use Sodeli\Account\Users;
use Sodeli\Http\ClientError;
use Sodeli\Http\Input;
use Sodeli\Http\Json;
use Sodeli\Mail\Mailer;

/**
 * POST /api/join/{token} {email, name, password, deviceName, code?}: makes the invited account, uses the invitation up
 * and logs this device in, answering {token, user}. 404 "invitation-invalid", or 409 "email-taken".
 *
 * The address must be one the invitation trusts (JoinStatusAction's `email` and `confirm`): the address it was emailed
 * to, else 422 "invitation-email" on "email"; or, where the server sends emails, one that `code` confirms (the code
 * JoinCodeAction emailed there), else 401 "wrong-code" on "code".
 */
final readonly class JoinAction
{
    public function __construct(
        private Invitations $invitations,
        private Users $users,
        private Devices $devices,
        private Mailer $mailer,
    ) {}

    /** @param array{token: string} $args */
    public function __invoke(ServerRequestInterface $request, ResponseInterface $response, array $args): ResponseInterface
    {
        $invitation = $this->invitations->findOpen($args['token']);
        if ($invitation === null) {
            throw new ClientError($request, 404, 'invitation-invalid');
        }
        $input = Input::of($request);
        $email = $input->email('email');
        $name = $input->string('name', 100);
        $password = $input->password('password', Passwords::MIN_LENGTH);
        $deviceName = $input->string('deviceName', 100);
        if ($invitation['email'] !== null && $invitation['email'] !== $email) {
            throw new ClientError($request, 422, 'invitation-email', 'email');
        }
        if ($invitation['email'] === null && $this->mailer->enabled()
            && !$this->invitations->checkCode($invitation['id'], $email, $input->optionalString('code', 50) ?? '')) {
            throw new ClientError($request, 401, 'wrong-code', 'code');
        }

        try {
            $userId = $this->invitations->accept($invitation['id'], $email, $name, $password);
        } catch (EmailTaken) {
            throw new ClientError($request, 409, 'email-taken', 'email');
        }
        if ($userId === null) {
            throw new ClientError($request, 404, 'invitation-invalid');
        }
        $device = $this->devices->create($userId, $deviceName);

        return Json::respond($response, ['token' => $device['token'], 'user' => $this->users->find($userId)?->toJson()], 201);
    }
}
