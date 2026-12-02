<?php

declare(strict_types=1);

namespace Sodeli\Http\Action;

use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Sodeli\Http\ClientError;
use Sodeli\Http\Json;
use Sodeli\Http\Middleware\AuthenticateMiddleware;
use Sodeli\Sync\ShareLinks;
use Sodeli\Sync\Spaces;

/**
 * The pages of a space that have a link, for every member: turning encryption on keeps them, and their subpages, in
 * plaintext, as the links show them. From API level 2 on.
 *
 * GET /api/spaces/{space}/linked-pages: {pages: [id, …]}. 404 for a space the user isn't a member of.
 */
final readonly class LinkedPagesAction
{
    public function __construct(
        private Spaces $spaces,
        private ShareLinks $links,
    ) {}

    /** @param array{space: string} $args */
    public function __invoke(ServerRequestInterface $request, ResponseInterface $response, array $args): ResponseInterface
    {
        $user = AuthenticateMiddleware::user($request);
        $spaceId = $args['space'];
        if (preg_match(Spaces::ID, $spaceId) !== 1 || $this->spaces->role($spaceId, $user->id) === null) {
            throw new ClientError($request, 404, 'not-found');
        }

        return Json::respond($response, ['pages' => $this->links->linkedPages($spaceId)]);
    }
}
