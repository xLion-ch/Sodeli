<?php

declare(strict_types=1);

namespace Sodeli\Http\Action;

use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Sodeli\Account\AccountSettings;
use Sodeli\Account\Limit;
use Sodeli\Account\PasswordResets;
use Sodeli\Account\Throttle;
use Sodeli\Account\Users;
use Sodeli\Http\AfterResponse;
use Sodeli\Http\ClientAddress;
use Sodeli\Http\ClientError;
use Sodeli\Http\Input;
use Sodeli\Mail\Emails;
use Sodeli\Mail\Language;
use Sodeli\Mail\Mailer;

/**
 * POST /api/auth/reset {email}: emails the account with that address a code for a new password (PasswordResets),
 * which ResetCodeAction takes. 204 whether there is such an account or not, so that nobody learns who has one; 404
 * "mail-off" where the server sends no emails (config.php), and then only the admin's reset link helps.
 *
 * Each request counts by its address, MAX_PER_ADDRESS in Throttle's window, then 429. An account gets at most
 * MAX_PER_ACCOUNT emails in that window; further requests answer 204 and send none, so nobody floods its inbox. The
 * email goes after the answer, or the answer takes AfterResponse::EVEN_SECONDS either way, so that its time doesn't
 * tell either.
 */
final readonly class ResetRequestAction
{
    public const int MAX_PER_ADDRESS = 10;
    public const int MAX_PER_ACCOUNT = 3;

    public function __construct(
        private Users $users,
        private PasswordResets $resets,
        private Throttle $throttle,
        private Mailer $mailer,
        private AccountSettings $settings,
        private AfterResponse $after,
    ) {}

    public function __invoke(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        if (!$this->mailer->enabled()) {
            throw new ClientError($request, 404, 'mail-off');
        }
        $started = microtime(true);
        $email = Input::of($request)->email('email');
        $byAddress = 'reset-address:' . ClientAddress::of($request);
        if ($this->throttle->attempt([new Limit($byAddress, self::MAX_PER_ADDRESS)]) === null) {
            throw new ClientError($request, 429, 'too-many-attempts');
        }

        $byAccount = 'reset-account:' . $email;
        $account = $this->users->findForLogin($email);
        $send = null;
        if ($account !== null && $this->throttle->attempt([new Limit($byAccount, self::MAX_PER_ACCOUNT)]) !== null) {
            $user = $account['user'];
            $language = $this->settings->language($user->id) ?? Language::fromHeader($request->getHeaderLine('Accept-Language'));
            $send = function () use ($user, $language): void {
                $this->mailer->send(Emails::passwordReset($language, $user->email, $user->name, $this->resets->createCode($user->id), PasswordResets::CODE_MINUTES));
            };
        }
        // An email takes its time, which would tell who has an account: it goes after the answer, or the answer waits.
        $this->after->evenly($send, $started);

        return $response->withStatus(204);
    }
}
