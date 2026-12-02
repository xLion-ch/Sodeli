<?php

declare(strict_types=1);

namespace Sodeli\Http\Action;

use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Sodeli\Account\Encryption;
use Sodeli\Http\ClientError;
use Sodeli\Http\Json;
use Sodeli\Http\Middleware\AuthenticateMiddleware;
use Sodeli\Sync\Change;
use Sodeli\Sync\FileTrash;
use Sodeli\Sync\Role;
use Sodeli\Sync\Spaces;
use Sodeli\Sync\Versions;

/**
 * A space's pages' versions.
 *
 * POST /api/spaces/{space}/versions, {versions: [{id, page, madeAt, snapshot}]}: stores the versions the space doesn't
 * have yet, at most Versions::PAGE at once, with the user and the device as who made them, prunes their pages'
 * versions, and answers {stored}. 404 for a space the user isn't a member of, 403 "read-only" for a reader. With
 * {replace: true}, replaces the snapshots of versions the space has instead, as its owner's device rewrites them
 * encrypted or in plaintext: only for the owner (403 "not-owner"), and only while their account's
 * encryption isn't off (409 "state").
 *
 * GET /api/spaces/{space}/versions?page=ID: {versions: [{id, madeAt, author, device}]}, the page's versions, the
 * newest first, without their snapshots. 404 for a space the user isn't a member of.
 *
 * GET /api/spaces/{space}/versions?all=1[&after=ID]: {versions: [{id, page, madeAt, author, device, snapshot}], next},
 * every version of the space with its snapshot, in pages by id, for a backup.
 */
final readonly class VersionsAction
{
    public function __construct(
        private Spaces $spaces,
        private Versions $versions,
        private FileTrash $trash,
        private Encryption $encryption,
    ) {}

    /** @param array{space: string} $args */
    public function __invoke(ServerRequestInterface $request, ResponseInterface $response, array $args): ResponseInterface
    {
        $user = AuthenticateMiddleware::user($request);
        $spaceId = $args['space'];
        $role = preg_match(Spaces::ID, $spaceId) === 1 ? $this->spaces->role($spaceId, $user->id) : null;
        if ($role === null) {
            throw new ClientError($request, 404, 'not-found');
        }

        if ($request->getMethod() === 'GET') {
            $query = $request->getQueryParams();
            if (isset($query['all'])) {
                $after = $query['after'] ?? '';
                if (!is_string($after) || ($after !== '' && preg_match(Change::ID, $after) !== 1)) {
                    throw new ClientError($request, 422, 'invalid', 'after');
                }

                return Json::respond($response, $this->versions->all($spaceId, $after));
            }
            $page = $query['page'] ?? null;
            if (!is_string($page) || preg_match(Change::RECORD, $page) !== 1) {
                throw new ClientError($request, 422, 'invalid', 'page');
            }

            return Json::respond($response, ['versions' => $this->versions->forPage($spaceId, $page)]);
        }

        if (!$role->canWrite()) {
            throw new ClientError($request, 403, 'read-only');
        }
        $now = (int) floor(microtime(true) * 1000);
        $input = $this->input($request, $now);
        if (self::replacing($request)) {
            if ($role !== Role::Owner) {
                throw new ClientError($request, 403, 'not-owner');
            }
            if (!$this->encryption->isRewriting($user->id)) {
                throw new ClientError($request, 409, 'state');
            }
            $replaced = $this->versions->replace($spaceId, $input);
            $this->trash->versionsChanged($spaceId, array_column($input, 'snapshot'), $replaced['replaced']);

            return Json::respond($response, ['stored' => $replaced['stored']]);
        }
        $pushed = $this->versions->push($spaceId, $user->id, AuthenticateMiddleware::deviceId($request), $input, $now);
        $this->trash->versionsChanged($spaceId, array_column($input, 'snapshot'), $pushed['pruned']);
        $this->trash->purge();

        return Json::respond($response, ['stored' => $pushed['stored']]);
    }

    private static function replacing(ServerRequestInterface $request): bool
    {
        $body = json_decode((string) $request->getBody(), false);

        return is_object($body) && ($body->replace ?? false) === true;
    }

    /** @return list<array{id: string, page: string, madeAt: int, snapshot: string}> */
    private function input(ServerRequestInterface $request, int $now): array
    {
        try {
            $body = json_decode((string) $request->getBody(), false, 64, JSON_THROW_ON_ERROR);
        } catch (\JsonException) {
            throw new ClientError($request, 400, 'invalid-body');
        }
        $list = is_object($body) ? ($body->versions ?? null) : null;
        if (!is_array($list) || !array_is_list($list) || $list === [] || count($list) > Versions::PAGE) {
            throw new ClientError($request, 422, 'invalid', 'versions');
        }
        $versions = [];
        foreach ($list as $index => $item) {
            $id = is_object($item) ? ($item->id ?? null) : null;
            $page = is_object($item) ? ($item->page ?? null) : null;
            $madeAt = is_object($item) ? ($item->madeAt ?? null) : null;
            $snapshot = is_object($item) ? ($item->snapshot ?? null) : null;
            // Made at a time that has been: a day ahead at most, for a clock that's off.
            if (!is_string($id) || preg_match(Change::ID, $id) !== 1
                || !is_string($page) || preg_match(Change::RECORD, $page) !== 1
                || !is_int($madeAt) || $madeAt <= 0 || $madeAt > $now + 86_400_000
                || !is_object($snapshot)) {
                throw new ClientError($request, 422, 'invalid', "versions.{$index}");
            }
            $json = json_encode($snapshot, JSON_THROW_ON_ERROR | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_PRESERVE_ZERO_FRACTION);
            if (strlen($json) > Versions::MAX_BYTES) {
                throw new ClientError($request, 413, 'too-large');
            }
            $versions[] = ['id' => $id, 'page' => $page, 'madeAt' => $madeAt, 'snapshot' => $json];
        }

        return $versions;
    }
}
