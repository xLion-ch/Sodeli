<?php

declare(strict_types=1);

namespace Sodeli\Http\Action;

use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Sodeli\Account\Limit;
use Sodeli\Account\Passwords;
use Sodeli\Account\Throttle;
use Sodeli\Http\ClientAddress;
use Sodeli\Http\ClientError;
use Sodeli\Http\Input;
use Sodeli\Http\Json;
use Sodeli\Sync\ShareLinks;

/**
 * A link's password, typed by whoever has the link, which then shows what it leads to (LinkAccess). From API level
 * 3 on.
 *
 * POST /api/shared/{token}/unlock {password}: {unlock, expiresAt}, the token to send as LinkAccess::UNLOCK_HEADER,
 * until ShareLinks::UNLOCK_SECONDS from now or the link's end. 403 "wrong-password" for another password; 409
 * "not-protected" for a link without one; 404 "not-found" for a link that was revoked, ended or never was.
 *
 * Wrong passwords count by address and link (MAX_FAILURES_PER_ADDRESS) and by link (MAX_FAILURES_PER_LINK), in
 * Throttle's window, then 429 "too-many-attempts".
 */
final readonly class SharedUnlockAction
{
    public const int MAX_FAILURES_PER_ADDRESS = 10;
    public const int MAX_FAILURES_PER_LINK = 100;

    public function __construct(
        private ShareLinks $links,
        private Passwords $passwords,
        private Throttle $throttle,
    ) {}

    /** @param array{token: string} $args */
    public function __invoke(ServerRequestInterface $request, ResponseInterface $response, array $args): ResponseInterface
    {
        $password = Input::of($request)->password('password');
        $link = $this->links->find($args['token']) ?? throw new ClientError($request, 404, 'not-found');
        if ($link['passwordHash'] === null) {
            throw new ClientError($request, 409, 'not-protected');
        }
        $attempt = $this->throttle->attempt([
            new Limit("link-unlock:{$link['id']}:" . ClientAddress::of($request), self::MAX_FAILURES_PER_ADDRESS),
            new Limit("link-unlock:{$link['id']}", self::MAX_FAILURES_PER_LINK),
        ]) ?? throw new ClientError($request, 429, 'too-many-attempts');
        if (!$this->passwords->verify($password, $link['passwordHash'])) {
            throw new ClientError($request, 403, 'wrong-password', 'password');
        }
        $attempt->succeeded();
        $unlock = $this->links->unlock($link['id'], $link['expiresAt']);

        return Json::respond($response, ['unlock' => $unlock['token'], 'expiresAt' => $unlock['expiresAt']])->withHeader('Cache-Control', 'no-store');
    }
}
