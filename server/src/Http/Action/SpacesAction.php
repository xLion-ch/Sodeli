<?php

declare(strict_types=1);

namespace Sodeli\Http\Action;

use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Sodeli\Http\Json;
use Sodeli\Http\Middleware\AuthenticateMiddleware;
use Sodeli\Sync\Spaces;

/**
 * GET /api/spaces: the spaces the user is a member of, {spaces: [{id, role, personal}]}, their personal one first.
 * Their names are records in them, which sync like any other.
 */
final readonly class SpacesAction
{
    public function __construct(private Spaces $spaces) {}

    public function __invoke(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        return Json::respond($response, ['spaces' => $this->spaces->listForUser(AuthenticateMiddleware::user($request)->id)]);
    }
}
