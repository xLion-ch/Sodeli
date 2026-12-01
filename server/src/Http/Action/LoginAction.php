<?php

declare(strict_types=1);

namespace Sodeli\Http\Action;

use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Sodeli\Account\Devices;
use Sodeli\Account\LoginTickets;
use Sodeli\Account\Passwords;
use Sodeli\Account\Throttle;
use Sodeli\Account\Users;
use Sodeli\Http\ClientAddress;
use Sodeli\Http\ClientError;
use Sodeli\Http\Input;
use Sodeli\Http\Json;

/**
 * POST /api/auth/login {email, password, deviceName}: logs a new device in, answering {token, user}. For an account
 * with two-factor login, it answers {twoFactor: true, ticket} instead, which LoginCodeAction takes with the code.
 *
 * Failures count by the address they come from and by the account they try, so neither one address nor many can
 * keep guessing one account's password: then 429 "too-many-attempts" for a while. A wrong address and a wrong
 * password get the same answer, in about the same time.
 */
final readonly class LoginAction
{
    public const int MAX_FAILURES_PER_ADDRESS = 20;
    public const int MAX_FAILURES_PER_ACCOUNT = 10;

    public function __construct(
        private Users $users,
        private Devices $devices,
        private Passwords $passwords,
        private Throttle $throttle,
        private LoginTickets $tickets,
    ) {}

    public function __invoke(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        $input = Input::of($request);
        $email = $input->email('email');
        $password = $input->password('password');
        $deviceName = $input->string('deviceName', 100);

        $byAddress = 'login-address:' . ClientAddress::of($request);
        $byAccount = 'login-account:' . $email;
        if (
            $this->throttle->isBlocked($byAddress, self::MAX_FAILURES_PER_ADDRESS)
            || $this->throttle->isBlocked($byAccount, self::MAX_FAILURES_PER_ACCOUNT)
        ) {
            throw new ClientError($request, 429, 'too-many-attempts');
        }

        $account = $this->users->findForLogin($email);
        if ($account === null) {
            $this->passwords->verifyNothing($password);
        }
        if ($account === null || !$this->passwords->verify($password, $account['passwordHash'])) {
            $this->throttle->fail($byAddress);
            $this->throttle->fail($byAccount);

            throw new ClientError($request, 401, 'wrong-credentials');
        }
        $this->throttle->clear($byAccount);

        $user = $account['user'];
        if ($this->passwords->needsRehash($account['passwordHash'])) {
            $this->users->updatePasswordHash($user->id, $this->passwords->hash($password));
        }
        if ($user->twoFactor) {
            return Json::respond($response, ['twoFactor' => true, 'ticket' => $this->tickets->create($user->id)]);
        }
        $device = $this->devices->create($user->id, $deviceName);

        return Json::respond($response, ['token' => $device['token'], 'user' => $user->toJson()]);
    }
}
