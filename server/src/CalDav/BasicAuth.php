<?php

declare(strict_types=1);

namespace Sodeli\CalDav;

use Psr\Http\Message\ServerRequestInterface;
use Sodeli\Account\CalendarPasswords;
use Sodeli\Account\Throttle;
use Sodeli\Account\User;
use Sodeli\Account\Users;
use Sodeli\Http\ClientAddress;

/**
 * CalDAV's login: Basic Auth with the account's email address and one of its calendar passwords (never the account's
 * own password, and never a device's token). Failures count in Throttle by address and by account, as logins do but
 * apart from them, so that a calendar app that keeps trying an old password slows down CalDAV alone.
 */
final readonly class BasicAuth
{
    public const int MAX_FAILURES_PER_ADDRESS = 20;
    public const int MAX_FAILURES_PER_ACCOUNT = 10;

    public function __construct(
        private CalendarPasswords $passwords,
        private Users $users,
        private Throttle $throttle,
    ) {}

    /**
     * The account and the calendar password's device, or null for no credentials or wrong ones (401), or
     * "throttled" after too many failures (also 401, which calendar apps take as asking for the password).
     *
     * @return array{user: User, deviceId: int}|null
     */
    public function authenticate(ServerRequestInterface $request): ?array
    {
        $credentials = self::credentials($request);
        if ($credentials === null) {
            return null;
        }
        [$email, $password] = $credentials;
        $byAddress = 'caldav-address:' . ClientAddress::of($request);
        $byAccount = 'caldav-account:' . mb_strtolower($email);
        if (
            $this->throttle->isBlocked($byAddress, self::MAX_FAILURES_PER_ADDRESS)
            || $this->throttle->isBlocked($byAccount, self::MAX_FAILURES_PER_ACCOUNT)
        ) {
            return null;
        }
        $found = $this->passwords->verify($email, $password);
        $user = $found === null ? null : $this->users->find($found['userId']);
        if ($found === null || $user === null) {
            $this->throttle->fail($byAddress);
            $this->throttle->fail($byAccount);

            return null;
        }
        $this->throttle->clear($byAccount);

        return ['user' => $user, 'deviceId' => $found['deviceId']];
    }

    /** @return array{string, string}|null the email address and the password of an Authorization: Basic header */
    private static function credentials(ServerRequestInterface $request): ?array
    {
        $header = $request->getHeaderLine('Authorization');
        if (!str_starts_with($header, 'Basic ')) {
            return null;
        }
        $decoded = base64_decode(trim(substr($header, 6)), true);
        if ($decoded === false || !str_contains($decoded, ':') || !mb_check_encoding($decoded, 'UTF-8')) {
            return null;
        }
        [$email, $password] = explode(':', $decoded, 2);

        return $email === '' || strlen($email) > 254 ? null : [$email, $password];
    }
}
