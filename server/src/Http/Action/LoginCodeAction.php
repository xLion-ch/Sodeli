<?php

declare(strict_types=1);

namespace Sodeli\Http\Action;

use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Sodeli\Account\AccountSettings;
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
use Sodeli\Mail\Emails;
use Sodeli\Mail\Language;
use Sodeli\Mail\Mailer;

/**
 * POST /api/auth/login/code {ticket, code, deviceName}: a login's second step, with the ticket the password got and
 * an OTP or a recovery code. Answers {token, user}, or 401 "wrong-code", or 401 "ticket-invalid" once the ticket
 * expired or had too many wrong codes. Wrong codes also count by account, so new tickets don't make guessing faster:
 * 10 in Throttle's window and 30 a day, then 429. And where the server sends emails, a wrong code tells the account
 * by email that someone had its password, at most once an hour.
 */
final readonly class LoginCodeAction
{
    public const int MAX_FAILURES_PER_ACCOUNT = 10;
    public const int MAX_FAILURES_PER_ACCOUNT_PER_DAY = 30;

    /** At most one email an hour tells the account that its password was right and a code wrong. */
    public const int EMAIL_SECONDS = 3600;

    public function __construct(
        private LoginTickets $tickets,
        private TwoFactor $twoFactor,
        private Users $users,
        private Devices $devices,
        private Throttle $throttle,
        private Mailer $mailer,
        private AccountSettings $settings,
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
        $attempt = $this->throttle->attempt([
            new Limit($byAccount, self::MAX_FAILURES_PER_ACCOUNT),
            new Limit($byAccount, self::MAX_FAILURES_PER_ACCOUNT_PER_DAY, Throttle::LONGEST_SECONDS),
        ]) ?? throw new ClientError($request, 429, 'too-many-attempts');
        if (!$this->twoFactor->verify($ticket['userId'], $code)) {
            $this->tickets->fail($ticket['id']);
            $this->throttle->fail('login-address:' . ClientAddress::of($request));
            $this->tellTheOwner($request, $ticket['userId']);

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

    /** Emails the account that someone may have its password, unless it was emailed within EMAIL_SECONDS. */
    private function tellTheOwner(ServerRequestInterface $request, int $userId): void
    {
        $user = $this->users->find($userId);
        if ($user === null || !$this->mailer->enabled()
            || $this->throttle->attempt([new Limit("login-code-email:{$userId}", 1, self::EMAIL_SECONDS)]) === null) {
            return;
        }
        $this->mailer->send(Emails::wrongCode(
            $this->settings->language($userId) ?? Language::fromHeader($request->getHeaderLine('Accept-Language')),
            $user->email,
            $user->name,
        ));
    }
}
