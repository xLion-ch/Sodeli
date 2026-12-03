<?php

declare(strict_types=1);

namespace Sodeli\Http\Action;

use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Sodeli\Account\Devices;
use Sodeli\Account\Limit;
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
 * Failures count three ways, each in Throttle's window, and past any of them it answers 429 "too-many-attempts" for a
 * while: by the address they come from (20; an IPv6 address by its /64, ClientAddress), by the account and that
 * address together (10), and by the account from all addresses (200). Each attempt counts before its password is
 * checked, so that many at once can't all get through. So one address can't keep guessing, and many can't guess one account fast, while a stranger
 * who knows an address can't lock its owner out: their failures hold up their own address alone, until a botnet's
 * reach the account's high cap. A wrong address and a wrong password get the same answer, in about the same time.
 */
final readonly class LoginAction
{
    public const int MAX_FAILURES_PER_ADDRESS = 20;
    public const int MAX_FAILURES_PER_ACCOUNT_FROM_ADDRESS = 10;
    public const int MAX_FAILURES_PER_ACCOUNT = 200;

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

        $address = ClientAddress::of($request);
        $byAddress = 'login-address:' . $address;
        $byAccountFromAddress = "login-account-address:{$email} {$address}";
        $byAccount = 'login-account:' . $email;
        $attempt = $this->throttle->attempt([
            new Limit($byAddress, self::MAX_FAILURES_PER_ADDRESS),
            new Limit($byAccountFromAddress, self::MAX_FAILURES_PER_ACCOUNT_FROM_ADDRESS),
            new Limit($byAccount, self::MAX_FAILURES_PER_ACCOUNT),
        ]) ?? throw new ClientError($request, 429, 'too-many-attempts');

        $account = $this->users->findForLogin($email);
        if ($account === null) {
            $this->passwords->verifyNothing($password);
        }
        if ($account === null || !$this->passwords->verify($password, $account['passwordHash'])) {
            throw new ClientError($request, 401, 'wrong-credentials');
        }
        $attempt->succeeded();
        $this->throttle->clear($byAccountFromAddress);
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
