<?php

declare(strict_types=1);

namespace Sodeli\Http;

use Psr\Http\Message\ServerRequestInterface;
use Sodeli\Account\Limit;
use Sodeli\Account\Passwords;
use Sodeli\Account\Throttle;
use Sodeli\Account\Users;

/**
 * Asks for the password again before a change to how the account logs in, so that a device left logged in isn't
 * enough to make it. Wrong passwords count, as at login.
 */
final readonly class ConfirmPassword
{
    public const int MAX_FAILURES = 10;

    public function __construct(
        private Users $users,
        private Passwords $passwords,
        private Throttle $throttle,
    ) {}

    /** @throws ClientError 403 "wrong-password" on the field "password", or 429 */
    public function check(ServerRequestInterface $request, int $userId, Input $input): void
    {
        $key = "confirm-password:{$userId}";
        $password = $input->password('password');
        $attempt = $this->throttle->attempt([new Limit($key, self::MAX_FAILURES)])
            ?? throw new ClientError($request, 429, 'too-many-attempts');
        $hash = $this->users->passwordHash($userId);
        if ($hash === null || !$this->passwords->verify($password, $hash)) {
            throw new ClientError($request, 403, 'wrong-password', 'password');
        }
        $attempt->succeeded();
        $this->throttle->clear($key);
    }
}
