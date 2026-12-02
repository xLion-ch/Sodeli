<?php

declare(strict_types=1);

namespace Sodeli\Http\Action;

use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Sodeli\Account\Encryption;
use Sodeli\Http\ClientError;
use Sodeli\Http\Input;
use Sodeli\Http\Json;
use Sodeli\Http\Middleware\AuthenticateMiddleware;
use Sodeli\Sync\Changes;
use Sodeli\Sync\Role;
use Sodeli\Sync\Spaces;

/**
 * A space's encryption, which its owner's device rewrites it for. Only for the space's owner: 404
 * for a space the user isn't a member of, 403 "not-owner" for its other members.
 *
 * PUT /api/spaces/{space}/encryption {encrypted}: marks the space as encrypted or not, and answers {encrypted}. 409
 * "state" for a space others are members of too, or, to encrypt it, when the account's encryption is off.
 * POST /api/spaces/{space}/compact: deletes the space's changes, keeping its records, once the device rewrote them, so
 * that nothing of what they were stays; answers {cursor}. 409 "state" while the account's encryption is off.
 */
final readonly class SpaceEncryptionAction
{
    public function __construct(
        private Spaces $spaces,
        private Encryption $encryption,
        private Changes $changes,
    ) {}

    /** @param array{space: string, what: string} $args */
    public function __invoke(ServerRequestInterface $request, ResponseInterface $response, array $args): ResponseInterface
    {
        $userId = AuthenticateMiddleware::user($request)->id;
        $spaceId = $args['space'];
        $role = preg_match(Spaces::ID, $spaceId) === 1 ? $this->spaces->role($spaceId, $userId) : null;
        if ($role === null) {
            throw new ClientError($request, 404, 'not-found');
        }
        if ($role !== Role::Owner) {
            throw new ClientError($request, 403, 'not-owner');
        }
        if ($args['what'] === 'compact') {
            if (!$this->encryption->isRewriting($userId)) {
                throw new ClientError($request, 409, 'state');
            }

            return Json::respond($response, ['cursor' => $this->changes->compact($spaceId)]);
        }
        $encrypted = Input::of($request)->optionalBool('encrypted') ?? throw new ClientError($request, 422, 'invalid', 'encrypted');
        if (!$this->encryption->mark($spaceId, $userId, $encrypted)) {
            throw new ClientError($request, 409, 'state');
        }

        return Json::respond($response, ['encrypted' => $encrypted]);
    }
}
