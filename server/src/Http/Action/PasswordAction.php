<?php

declare(strict_types=1);

namespace Sodeli\Http\Action;

use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Sodeli\Account\Devices;
use Sodeli\Account\Passwords;
use Sodeli\Account\Users;
use Sodeli\Http\ConfirmPassword;
use Sodeli\Http\Input;
use Sodeli\Http\Middleware\AuthenticateMiddleware;

/**
 * POST /api/auth/password {password, newPassword}: changes the account's password, with its current one, and logs out
 * the account's other devices, so that whoever knew the old one and logged in with it is out too. This device stays,
 * and so do calendar passwords, which are apart from it. 204; 403 "wrong-password" on "password", counted as at
 * login; 422 "invalid" on "newPassword" for one shorter than Passwords::MIN_LENGTH.
 */
final readonly class PasswordAction
{
    public function __construct(
        private ConfirmPassword $confirmPassword,
        private Users $users,
        private Passwords $passwords,
        private Devices $devices,
    ) {}

    public function __invoke(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        $user = AuthenticateMiddleware::user($request);
        $input = Input::of($request);
        $newPassword = $input->password('newPassword', Passwords::MIN_LENGTH);
        $this->confirmPassword->check($request, $user->id, $input);

        $this->users->updatePasswordHash($user->id, $this->passwords->hash($newPassword));
        $this->devices->logOut($user->id, except: AuthenticateMiddleware::deviceId($request));

        return $response->withStatus(204);
    }
}
