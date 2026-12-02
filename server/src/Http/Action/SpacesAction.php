<?php

declare(strict_types=1);

namespace Sodeli\Http\Action;

use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Sodeli\Account\Encryption;
use Sodeli\Http\Json;
use Sodeli\Http\Middleware\AuthenticateMiddleware;
use Sodeli\Sync\Spaces;

/**
 * GET /api/spaces: the spaces the user is a member of, {spaces: [{id, role, personal, encrypted}], encryption}, their
 * personal one first, and the account's encryption, {state, salt, check} (Account\Encryption), which the sync looks at
 * before every pull. Their names are records in them, which sync like any other.
 */
final readonly class SpacesAction
{
    public function __construct(
        private Spaces $spaces,
        private Encryption $encryption,
    ) {}

    public function __invoke(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        $userId = AuthenticateMiddleware::user($request)->id;

        return Json::respond($response, ['spaces' => $this->spaces->listForUser($userId), 'encryption' => $this->encryption->of($userId)]);
    }
}
