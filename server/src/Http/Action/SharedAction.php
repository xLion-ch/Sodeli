<?php

declare(strict_types=1);

namespace Sodeli\Http\Action;

use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Sodeli\Http\ClientError;
use Sodeli\Http\Json;
use Sodeli\Http\LinkAccess;
use Sodeli\Sync\Files;
use Sodeli\Sync\SharedPages;

/**
 * What a link shows, to anyone who has it, without a login, after its password where it asks for one (LinkAccess).
 *
 * GET /api/shared/{token}: {space, page, records, editable}, the page and its subpages as the server has them now
 * (SharedPages), which the app shows, and edits where the link is editable (SharedChangesAction).
 * GET /api/shared/{token}/files/{file}: one of the files those pages use, as FileAction answers it.
 *
 * 404 "not-found" for a link that was revoked, ended or never was, and for one whose page is in the trash; 403
 * "locked" for one that asks for its password, without its unlock.
 */
final readonly class SharedAction
{
    public function __construct(
        private LinkAccess $access,
        private SharedPages $pages,
        private Files $files,
    ) {}

    /** @param array{token: string, file?: string} $args */
    public function __invoke(ServerRequestInterface $request, ResponseInterface $response, array $args): ResponseInterface
    {
        $link = $this->access->open($request, $args['token']);
        $records = $this->pages->records($link['space'], $link['page']);
        if ($records === null) {
            throw new ClientError($request, 404, 'not-found');
        }
        $file = $args['file'] ?? null;
        if ($file === null) {
            return Json::respond($response, ['space' => $link['space'], 'page' => $link['page'], 'records' => $records, 'editable' => $link['editable']])
                ->withHeader('Cache-Control', 'no-store')
                ->withHeader('X-Robots-Tag', 'noindex');
        }
        if (!in_array($file, SharedPages::files($records), true)) {
            throw new ClientError($request, 404, 'not-found');
        }

        return FileAction::send($request, $response, $this->files, $link['space'], $file);
    }
}
