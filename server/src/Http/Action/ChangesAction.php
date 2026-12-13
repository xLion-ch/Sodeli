<?php

declare(strict_types=1);

namespace Sodeli\Http\Action;

use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Sodeli\Http\ClientError;
use Sodeli\Http\Json;
use Sodeli\Http\Middleware\AuthenticateMiddleware;
use Sodeli\Sync\Changes;
use Sodeli\Sync\Pushes;
use Sodeli\Sync\Role;
use Sodeli\Sync\Spaces;

/**
 * A space's changes, the sync's two halves. Both answer `now`, the server's time in milliseconds, by which devices
 * correct their clocks.
 *
 * POST /api/spaces/{space}/changes, {changes: [{id, record, type, set, hlc}]}: stores the changes the space doesn't
 * have yet, at most Changes::PAGE at once, and answers {stored, now}. A space that doesn't exist yet is made, with
 * the user as owner: a device made it offline. 404 for another's space, 403 "read-only" for a reader, and 403
 * "not-owner" for an editor's change to the space's name: its record of type "space", whose id is the space's, by
 * whatever type the change names, since a record keeps the type it was made with (Changes::merge()).
 *
 * GET /api/spaces/{space}/changes?after=N: {changes, cursor, more, now}, the changes after cursor N in pages
 * (Changes::since()), or {reset: true} when they were deleted: the device starts over from the records. 404
 * for a space the user isn't a member of.
 */
final readonly class ChangesAction
{
    public function __construct(
        private Spaces $spaces,
        private Changes $changes,
        private Pushes $pushes,
    ) {}

    /** @param array{space: string} $args */
    public function __invoke(ServerRequestInterface $request, ResponseInterface $response, array $args): ResponseInterface
    {
        $user = AuthenticateMiddleware::user($request);
        $spaceId = $args['space'];
        if (preg_match(Spaces::ID, $spaceId) !== 1) {
            throw new ClientError($request, 404, 'not-found');
        }
        $role = $this->spaces->role($spaceId, $user->id);

        if ($request->getMethod() === 'GET') {
            if ($role === null) {
                throw new ClientError($request, 404, 'not-found');
            }
            $after = $request->getQueryParams()['after'] ?? '0';
            if (!is_string($after) || preg_match('/^\d{1,19}$/', $after) !== 1) {
                throw new ClientError($request, 422, 'invalid', 'after');
            }

            return Json::respond($response, $this->changes->since($spaceId, (int) $after) + ['now' => self::now()]);
        }

        $changes = ChangesInput::read($request);
        if ($role === null) {
            // A space made offline arrives with its first push. Someone else's is as good as missing.
            if ($this->spaces->exists($spaceId) || !$this->spaces->create($spaceId, $user->id)) {
                throw new ClientError($request, 404, 'not-found');
            }
        } elseif (!$role->canWrite()) {
            throw new ClientError($request, 403, 'read-only');
        } elseif ($role !== Role::Owner) {
            foreach ($changes as $change) {
                if ($change->type === 'space' || $change->record === $spaceId) {
                    throw new ClientError($request, 403, 'not-owner');
                }
            }
        }
        $stored = $this->pushes->push($spaceId, $user->id, AuthenticateMiddleware::deviceId($request), $changes);

        return Json::respond($response, ['stored' => $stored, 'now' => self::now()]);
    }

    private static function now(): int
    {
        return (int) floor(microtime(true) * 1000);
    }
}
