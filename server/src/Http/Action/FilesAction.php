<?php

declare(strict_types=1);

namespace Sodeli\Http\Action;

use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Sodeli\Http\ClientError;
use Sodeli\Http\Json;
use Sodeli\Http\Middleware\AuthenticateMiddleware;
use Sodeli\Sync\Files;
use Sodeli\Sync\Spaces;

/**
 * GET /api/spaces/{space}/files[?after=<id>]: the space's files, {files: [{id, name, type, size}], next}, by id, at most
 * PAGE at once, those in the trash too; `next` is the id to go on after, null after the last. For the owner's device
 * as it rewrites them encrypted or in plaintext. 404 for a space the user isn't a member of.
 */
final readonly class FilesAction
{
    public const int PAGE = 200;

    public function __construct(
        private Spaces $spaces,
        private Files $files,
    ) {}

    /** @param array{space: string} $args */
    public function __invoke(ServerRequestInterface $request, ResponseInterface $response, array $args): ResponseInterface
    {
        $spaceId = $args['space'];
        if (preg_match(Spaces::ID, $spaceId) !== 1 || $this->spaces->role($spaceId, AuthenticateMiddleware::user($request)->id) === null) {
            throw new ClientError($request, 404, 'not-found');
        }
        $after = $request->getQueryParams()['after'] ?? '';
        if (!is_string($after) || ($after !== '' && preg_match(Files::ID, $after) !== 1)) {
            throw new ClientError($request, 422, 'invalid', 'after');
        }
        $files = $this->files->listForSpace($spaceId, $after, self::PAGE + 1);
        $next = null;
        if (count($files) > self::PAGE) {
            $files = array_slice($files, 0, self::PAGE);
            $next = $files[self::PAGE - 1]['id'];
        }

        return Json::respond($response, ['files' => $files, 'next' => $next]);
    }
}
