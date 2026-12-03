<?php

declare(strict_types=1);

namespace Sodeli\Http\Action;

use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Sodeli\Account\PasswordResets;
use Sodeli\Account\Passwords;
use Sodeli\Account\Users;
use Sodeli\Http\ClientError;
use Sodeli\Http\Input;
use Sodeli\Http\Json;

/**
 * An admin's reset link, without a login:
 *
 * - GET /api/reset/{token}: {name, email} of the account it's for.
 * - POST /api/reset/{token} {password}: sets the new password, logs out all of the account's devices, and answers
 *   204; the account then logs in with it, and its second step if it has one. 422 "invalid" on "password" for one
 *   shorter than Passwords::MIN_LENGTH.
 *
 * 404 "reset-invalid" for a link that was used, replaced or expired, or never was.
 */
final readonly class ResetAction
{
    public function __construct(
        private PasswordResets $resets,
        private Users $users,
    ) {}

    /** @param array{token: string} $args */
    public function __invoke(ServerRequestInterface $request, ResponseInterface $response, array $args): ResponseInterface
    {
        $reset = $this->resets->findLink($args['token']);
        $user = $reset === null ? null : $this->users->find($reset['userId']);
        if ($reset === null || $user === null) {
            throw new ClientError($request, 404, 'reset-invalid');
        }
        if ($request->getMethod() === 'GET') {
            return Json::respond($response, ['name' => $user->name, 'email' => $user->email])->withHeader('Cache-Control', 'no-store');
        }
        $password = Input::of($request)->password('password', Passwords::MIN_LENGTH);
        if (!$this->resets->complete($reset['id'], $user->id, $password)) {
            throw new ClientError($request, 404, 'reset-invalid');
        }

        return $response->withStatus(204);
    }
}
