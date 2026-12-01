<?php

declare(strict_types=1);

namespace Sodeli\Http\Action;

use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Sodeli\Http\ClientError;
use Sodeli\Http\Json;
use Sodeli\Http\Middleware\AuthenticateMiddleware;
use Sodeli\Sync\Change;
use Sodeli\Sync\Changes;
use Sodeli\Sync\Spaces;

/**
 * GET /api/spaces/{space}/records[?after=<id>]: a new device's start, the space's records as they are now, with their
 * fields' stamps, in pages by id: {records: [{id, type, fields, stamps}], next, now}, plus `cursor` on the first page.
 * The device pulls the changes after that cursor next. A change made while it pages through may show in both, which
 * merges to the same. 404 for a space the user isn't a member of.
 */
final readonly class RecordsAction
{
    public function __construct(
        private Spaces $spaces,
        private Changes $changes,
    ) {}

    /** @param array{space: string} $args */
    public function __invoke(ServerRequestInterface $request, ResponseInterface $response, array $args): ResponseInterface
    {
        $spaceId = $args['space'];
        if (preg_match(Spaces::ID, $spaceId) !== 1 || $this->spaces->role($spaceId, AuthenticateMiddleware::user($request)->id) === null) {
            throw new ClientError($request, 404, 'not-found');
        }
        $after = $request->getQueryParams()['after'] ?? null;
        if ($after !== null && (!is_string($after) || preg_match(Change::RECORD, $after) !== 1)) {
            throw new ClientError($request, 422, 'invalid', 'after');
        }
        // The cursor first: whatever the records then show is at least as new.
        $cursor = $after === null ? ['cursor' => $this->changes->cursor($spaceId)] : [];
        $page = $this->changes->records($spaceId, $after ?? '');

        return Json::respond($response, $page + $cursor + ['now' => (int) floor(microtime(true) * 1000)]);
    }
}
