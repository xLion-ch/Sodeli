<?php

declare(strict_types=1);

namespace Sodeli\Http\Action;

use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Sodeli\Account\AccountSettings;
use Sodeli\Account\PasswordResets;
use Sodeli\Account\Throttle;
use Sodeli\Account\Users;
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
 * MAX_PER_ACCOUNT emails in that window; further requests answer 204 and send none, so nobody floods its inbox.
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
    ) {}

    public function __invoke(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        if (!$this->mailer->enabled()) {
            throw new ClientError($request, 404, 'mail-off');
        }
        $email = Input::of($request)->email('email');
        $byAddress = 'reset-address:' . ClientAddress::of($request);
        if ($this->throttle->isBlocked($byAddress, self::MAX_PER_ADDRESS)) {
            throw new ClientError($request, 429, 'too-many-attempts');
        }
        $this->throttle->fail($byAddress);

        $byAccount = 'reset-account:' . $email;
        $account = $this->users->findForLogin($email);
        if ($account !== null && !$this->throttle->isBlocked($byAccount, self::MAX_PER_ACCOUNT)) {
            $this->throttle->fail($byAccount);
            $user = $account['user'];
            $this->mailer->send(Emails::passwordReset(
                $this->settings->language($user->id) ?? Language::fromHeader($request->getHeaderLine('Accept-Language')),
                $user->email,
                $user->name,
                $this->resets->createCode($user->id),
                PasswordResets::CODE_MINUTES,
            ));
        }

        return $response->withStatus(204);
    }
}
