<?php

declare(strict_types=1);

namespace Sodeli\Http\Action;

use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Sodeli\Http\Json;
use Sodeli\Http\Middleware\AuthenticateMiddleware;
use Sodeli\Sync\FileTrash;

/**
 * GET /api/files/trash: the files in the trash of the user's spaces, the latest first, {files: [{space, id, name,
 * type, size, trashedAt, deletesAt, record, recordType}]}: when each went into it and will be deleted, and the
 * record that last held it, a block or a page, for the app to put it back there.
 */
final readonly class FileTrashAction
{
    public function __construct(private FileTrash $trash) {}

    public function __invoke(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        return Json::respond($response, ['files' => $this->trash->listForUser(AuthenticateMiddleware::user($request)->id)]);
    }
}
