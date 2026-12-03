<?php

declare(strict_types=1);

namespace Sodeli\Http\Action;

use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Sodeli\Account\PasswordResets;
use Sodeli\Account\Users;
use Sodeli\Http\ClientError;
use Sodeli\Http\FreshConfirmation;
use Sodeli\Http\Json;
use Sodeli\Http\Middleware\AuthenticateMiddleware;

/**
 * POST /api/admin/users/{id}/reset-link: the admin's link that sets a new password for an account which forgot its
 * own, once, within PasswordResets::LINK_HOURS: {url, expiresAt}, for the admin to hand over. It replaces the account's
 * last link. Needs a fresh confirmation (403 "confirm-needed"), since it hands over any account. 404 for no such
 * account, 409 "self" for the admin's own, which changes its password in the settings.
 */
final readonly class ResetLinkAction
{
    public function __construct(
        private Users $users,
        private PasswordResets $resets,
        private FreshConfirmation $confirmation,
    ) {}

    /** @param array{id: string} $args */
    public function __invoke(ServerRequestInterface $request, ResponseInterface $response, array $args): ResponseInterface
    {
        $admin = AuthenticateMiddleware::user($request);
        $user = $this->users->find((int) $args['id']);
        if ($user === null) {
            throw new ClientError($request, 404, 'not-found');
        }
        if ($user->id === $admin->id) {
            throw new ClientError($request, 409, 'self');
        }
        $this->confirmation->require($request);
        $link = $this->resets->createLink($user->id, $admin->id);
        $uri = $request->getUri();

        return Json::respond($response, [
            'url' => "{$uri->getScheme()}://{$uri->getAuthority()}/reset/{$link['token']}",
            'expiresAt' => $link['expiresAt'],
        ], 201);
    }
}
