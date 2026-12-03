<?php

declare(strict_types=1);

namespace Sodeli\Http\Action;

use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Sodeli\Account\Limit;
use Sodeli\Account\PasswordResets;
use Sodeli\Account\Passwords;
use Sodeli\Account\Throttle;
use Sodeli\Account\Users;
use Sodeli\Http\ClientAddress;
use Sodeli\Http\ClientError;
use Sodeli\Http\Input;

/**
 * POST /api/auth/reset/code {email, code, password}: sets a new password with the code ResetRequestAction emailed,
 * logs out all of the account's devices, and answers 204; the account then logs in with it, and its second step if it
 * has one. 401 "wrong-code" on "code" for a wrong, used or expired code, or an address with no account, alike; 422
 * "invalid" on "password" for one shorter than Passwords::MIN_LENGTH. Wrong codes count by address
 * (MAX_FAILURES_PER_ADDRESS, then 429), and by code (PasswordResets::MAX_CODE_FAILURES, then it's gone).
 */
final readonly class ResetCodeAction
{
    public const int MAX_FAILURES_PER_ADDRESS = 20;

    public function __construct(
        private Users $users,
        private PasswordResets $resets,
        private Throttle $throttle,
    ) {}

    public function __invoke(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        $input = Input::of($request);
        $email = $input->email('email');
        $code = $input->string('code', 50);
        $password = $input->password('password', Passwords::MIN_LENGTH);
        $byAddress = 'reset-code-address:' . ClientAddress::of($request);
        $attempt = $this->throttle->attempt([new Limit($byAddress, self::MAX_FAILURES_PER_ADDRESS)])
            ?? throw new ClientError($request, 429, 'too-many-attempts');
        $account = $this->users->findForLogin($email);
        $reset = $account === null ? null : $this->resets->checkCode($account['user']->id, $code);
        if ($account === null || $reset === null || !$this->resets->complete($reset, $account['user']->id, $password)) {
            throw new ClientError($request, 401, 'wrong-code', 'code');
        }
        $attempt->succeeded();

        return $response->withStatus(204);
    }
}
