<?php

declare(strict_types=1);

namespace Sodeli\Http\Action;

use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Sodeli\Account\Encryption;
use Sodeli\Http\Json;
use Sodeli\Http\Middleware\AuthenticateMiddleware;

/**
 * GET /api/auth/me: the logged-in user, {user}, which the app refreshes when it opens, with their account's encryption,
 * {state, salt, check} (Account\Encryption), as `user.encryption`.
 */
final readonly class MeAction
{
    public function __construct(private Encryption $encryption) {}

    public function __invoke(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        $user = AuthenticateMiddleware::user($request);

        return Json::respond($response, ['user' => $user->toJson() + ['encryption' => $this->encryption->of($user->id)]]);
    }
}
