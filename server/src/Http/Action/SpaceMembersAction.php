<?php

declare(strict_types=1);

namespace Sodeli\Http\Action;

use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Sodeli\Account\AccountSettings;
use Sodeli\Account\Encryption;
use Sodeli\Account\Users;
use Sodeli\Http\ClientError;
use Sodeli\Http\Input;
use Sodeli\Http\Json;
use Sodeli\Http\Middleware\AuthenticateMiddleware;
use Sodeli\Mail\Emails;
use Sodeli\Mail\Language;
use Sodeli\Mail\Mailer;
use Sodeli\Sync\LastOwner;
use Sodeli\Sync\Role;
use Sodeli\Sync\Spaces;

/**
 * A space's members. Every member sees them; only owners change them. 404 for a space the user isn't a member of.
 *
 * GET /api/spaces/{space}/members: {members: [{id, name, email, role}]}, owners first.
 * POST /api/spaces/{space}/members {user, role}: shares the space with another user of the server, who gets an email
 * saying so where config.php sends emails, in their language (their settings', else the request's). 422 "personal"
 * for a personal space, 409 "encrypted" for an encrypted one (its owner's device rewrites it in plaintext first), 409
 * "member" for a member already, 422 "invalid" for a user who doesn't exist.
 * PUT /api/spaces/{space}/members/{member} {role}: changes a member's role.
 * DELETE /api/spaces/{space}/members/{member}: takes a member out, or, for the user themselves, leaves the space,
 * which every member may.
 * ({member}, not {user}: Slim puts a route's arguments on the request, where "user" is the one logged in.)
 * The last owner can't be demoted or taken out: 409 "last-owner". Others than owners: 403 "not-owner".
 */
final readonly class SpaceMembersAction
{
    public function __construct(
        private Spaces $spaces,
        private Users $users,
        private Mailer $mailer,
        private AccountSettings $settings,
        private Encryption $encryption,
    ) {}

    /** @param array{space: string, member?: string} $args */
    public function __invoke(ServerRequestInterface $request, ResponseInterface $response, array $args): ResponseInterface
    {
        $spaceId = $args['space'];
        $userId = AuthenticateMiddleware::user($request)->id;
        $role = preg_match(Spaces::ID, $spaceId) === 1 ? $this->spaces->role($spaceId, $userId) : null;
        if ($role === null) {
            throw new ClientError($request, 404, 'not-found');
        }
        if ($request->getMethod() === 'GET') {
            return Json::respond($response, ['members' => $this->spaces->members($spaceId)]);
        }
        $leaving = $request->getMethod() === 'DELETE' && (int) ($args['member'] ?? 0) === $userId;
        if ($role !== Role::Owner && !$leaving) {
            throw new ClientError($request, 403, 'not-owner');
        }

        try {
            return match ($request->getMethod()) {
                'POST' => $this->share($request, $response, $spaceId),
                'PUT' => $this->setRole($request, $response, $spaceId, (int) ($args['member'] ?? 0)),
                default => $this->remove($request, $response, $spaceId, (int) ($args['member'] ?? 0)),
            };
        } catch (LastOwner) {
            throw new ClientError($request, 409, 'last-owner');
        }
    }

    private function share(ServerRequestInterface $request, ResponseInterface $response, string $spaceId): ResponseInterface
    {
        $input = Input::of($request);
        $userId = $input->int('user');
        $role = self::roleOf($request, $input);
        if ($this->spaces->isPersonal($spaceId)) {
            throw new ClientError($request, 422, 'personal');
        }
        if ($this->encryption->isEncrypted($spaceId)) {
            throw new ClientError($request, 409, 'encrypted');
        }
        $member = $this->users->find($userId);
        if ($member === null) {
            throw new ClientError($request, 422, 'invalid', 'user');
        }
        if (!$this->spaces->share($spaceId, $userId, $role)) {
            throw new ClientError($request, 409, 'member');
        }
        if ($this->mailer->enabled()) {
            $uri = $request->getUri();
            $this->mailer->send(Emails::shared(
                $this->settings->language($userId) ?? Language::fromHeader($request->getHeaderLine('Accept-Language')),
                $member->email,
                $member->name,
                AuthenticateMiddleware::user($request)->name,
                $this->spaces->name($spaceId),
                $role->value,
                "{$uri->getScheme()}://{$uri->getAuthority()}/",
            ));
        }

        return $response->withStatus(204);
    }

    private function setRole(ServerRequestInterface $request, ResponseInterface $response, string $spaceId, int $userId): ResponseInterface
    {
        if (!$this->spaces->setRole($spaceId, $userId, self::roleOf($request, Input::of($request)))) {
            throw new ClientError($request, 404, 'not-found');
        }

        return $response->withStatus(204);
    }

    private function remove(ServerRequestInterface $request, ResponseInterface $response, string $spaceId, int $userId): ResponseInterface
    {
        if (!$this->spaces->removeMember($spaceId, $userId)) {
            throw new ClientError($request, 404, 'not-found');
        }

        return $response->withStatus(204);
    }

    private static function roleOf(ServerRequestInterface $request, Input $input): Role
    {
        return Role::tryFrom($input->string('role', 8)) ?? throw new ClientError($request, 422, 'invalid', 'role');
    }
}
