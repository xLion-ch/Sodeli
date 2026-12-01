<?php

declare(strict_types=1);

namespace Sodeli\Http\Action;

use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Sodeli\Http\ClientError;
use Sodeli\Http\Json;
use Sodeli\Http\Middleware\AuthenticateMiddleware;
use Sodeli\Sync\Change;
use Sodeli\Sync\Spaces;
use Sodeli\Sync\Versions;

/**
 * GET /api/spaces/{space}/versions/{version}: {id, page, madeAt, author, device, snapshot}, one version with its
 * snapshot. 404 for a space the user isn't a member of, or a version it doesn't have (any more: pruned).
 */
final readonly class VersionAction
{
    public function __construct(
        private Spaces $spaces,
        private Versions $versions,
    ) {}

    /** @param array{space: string, version: string} $args */
    public function __invoke(ServerRequestInterface $request, ResponseInterface $response, array $args): ResponseInterface
    {
        $user = AuthenticateMiddleware::user($request);
        $spaceId = $args['space'];
        $id = $args['version'];
        if (preg_match(Spaces::ID, $spaceId) !== 1 || preg_match(Change::ID, $id) !== 1
            || $this->spaces->role($spaceId, $user->id) === null) {
            throw new ClientError($request, 404, 'not-found');
        }
        $version = $this->versions->get($spaceId, $id) ?? throw new ClientError($request, 404, 'not-found');

        return Json::respond($response, [...$version, 'snapshot' => json_decode($version['snapshot'], false, 512, JSON_THROW_ON_ERROR)]);
    }
}
