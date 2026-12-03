<?php

declare(strict_types=1);

namespace Sodeli\Http\Action;

use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Sodeli\Account\Devices;
use Sodeli\Account\Limit;
use Sodeli\Account\LoginTickets;
use Sodeli\Account\Throttle;
use Sodeli\Account\TwoFactor;
use Sodeli\Account\Users;
use Sodeli\Http\ClientAddress;
use Sodeli\Http\ClientError;
use Sodeli\Http\Input;
use Sodeli\Http\Json;

/**
 * POST /api/auth/login/code {ticket, code, deviceName}: a login's second step, with the ticket the password got and
 * an OTP or a recovery code. Answers {token, user}, or 401 "wrong-code", or 401 "ticket-invalid" once the ticket
 * expired or had too many wrong codes. Wrong codes also count by account, so new tickets don't make guessing faster.
 */
final readonly class LoginCodeAction
{
    public const int MAX_FAILURES_PER_ACCOUNT = 10;

    public function __construct(
        private LoginTickets $tickets,
        private TwoFactor $twoFactor,
        private Users $users,
        private Devices $devices,
        private Throttle $throttle,
    ) {}

    public function __invoke(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        $input = Input::of($request);
        $ticket = $this->tickets->find($input->string('ticket', 100));
        $code = $input->string('code', 50);
        $deviceName = $input->string('deviceName', 100);
        if ($ticket === null) {
            throw new ClientError($request, 401, 'ticket-invalid');
        }

        $byAccount = "login-code:{$ticket['userId']}";
        $attempt = $this->throttle->attempt([new Limit($byAccount, self::MAX_FAILURES_PER_ACCOUNT)])
            ?? throw new ClientError($request, 429, 'too-many-attempts');
        if (!$this->twoFactor->verify($ticket['userId'], $code)) {
            $this->tickets->fail($ticket['id']);
            $this->throttle->fail('login-address:' . ClientAddress::of($request));

            throw new ClientError($request, 401, 'wrong-code', 'code');
        }
        $attempt->succeeded();
        $this->tickets->delete($ticket['id']);
        $this->throttle->clear($byAccount);

        $user = $this->users->find($ticket['userId']);
        if ($user === null) {
            throw new ClientError($request, 401, 'ticket-invalid');
        }
        $device = $this->devices->create($user->id, $deviceName);

        return Json::respond($response, ['token' => $device['token'], 'user' => $user->toJson()]);
    }
}
