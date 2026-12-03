<?php

declare(strict_types=1);

namespace Sodeli\Http\Action;

use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Sodeli\Http\ClientError;
use Sodeli\Http\Json;
use Sodeli\Http\LinkAccess;
use Sodeli\Sync\Changes;
use Sodeli\Sync\Encryption;
use Sodeli\Sync\Pushes;
use Sodeli\Sync\SharedPages;
use Sodeli\Sync\Spaces;

/**
 * A link's sync, without a login, as a device's is (RecordsAction, ChangesAction), within the link's pages
 * (SharedPages), after its password where it asks for one (LinkAccess).
 *
 * GET /api/shared/{token}/records: {records, next: null, cursor, now}, the link's records as they are now.
 * GET /api/shared/{token}/changes?after=N: {changes, cursor, more, now}, the changes after cursor N to the link's
 * records.
 * POST /api/shared/{token}/changes {changes}: an editable link's edits, stored as its maker's, {stored, now}. 403
 * "read-only" for a link that only shows, or whose maker can't edit the space any more (or is gone); 403
 * "out-of-scope" for a change beyond the link's pages (ChangesInput validates them as for a device), and 409 as a
 * device's for plaintext into an encrypted space's pages that aren't plain. Pulls answer {reset: true} as a device's.
 *
 * 404 "not-found" for a link that was revoked, ended or never was, and for one whose page is in the trash; 403
 * "locked" for one that asks for its password, without its unlock.
 */
final readonly class SharedChangesAction
{
    public function __construct(
        private LinkAccess $access,
        private SharedPages $pages,
        private Changes $changes,
        private Pushes $pushes,
        private Spaces $spaces,
        private Encryption $encryption,
    ) {}

    /** @param array{token: string, what: string} $args */
    public function __invoke(ServerRequestInterface $request, ResponseInterface $response, array $args): ResponseInterface
    {
        $link = $this->access->open($request, $args['token']);
        $tree = $this->pages->tree($link['space'], $link['page']);
        if ($tree === null) {
            throw new ClientError($request, 404, 'not-found');
        }
        $space = $link['space'];

        if ($args['what'] === 'records') {
            // The cursor first: whatever the records then show is at least as new.
            $cursor = $this->changes->cursor($space);

            return self::respond($response, [
                'records' => $this->pages->records($space, $link['page']) ?? [],
                'next' => null,
                'cursor' => $cursor,
                'now' => self::now(),
            ]);
        }

        if ($request->getMethod() === 'GET') {
            $after = $request->getQueryParams()['after'] ?? '0';
            if (!is_string($after) || preg_match('/^\d{1,19}$/', $after) !== 1) {
                throw new ClientError($request, 422, 'invalid', 'after');
            }
            $page = $this->changes->since($space, (int) $after);

            return self::respond($response, ['changes' => $this->pages->changes($space, $tree, $page['changes'])] + $page + ['now' => self::now()]);
        }

        $changes = ChangesInput::read($request);
        $maker = $link['createdBy'];
        if (!$link['editable'] || $maker === null || !($this->spaces->role($space, $maker)?->canWrite() ?? false)) {
            throw new ClientError($request, 403, 'read-only');
        }
        if (!$this->pages->allows($space, $link['page'], $tree, $changes)) {
            throw new ClientError($request, 403, 'out-of-scope');
        }

        $refusal = $this->encryption->refusal($space, $changes);
        if ($refusal !== null) {
            throw new ClientError($request, 409, $refusal);
        }

        return self::respond($response, ['stored' => $this->pushes->push($space, $maker, null, $changes), 'now' => self::now()]);
    }

    /** @param array<string, mixed> $body */
    private static function respond(ResponseInterface $response, array $body): ResponseInterface
    {
        return Json::respond($response, $body)->withHeader('Cache-Control', 'no-store')->withHeader('X-Robots-Tag', 'noindex');
    }

    private static function now(): int
    {
        return (int) floor(microtime(true) * 1000);
    }
}
