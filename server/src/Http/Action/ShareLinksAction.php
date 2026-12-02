<?php

declare(strict_types=1);

namespace Sodeli\Http\Action;

use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Sodeli\Account\Encryption;
use Sodeli\Http\ClientError;
use Sodeli\Http\Input;
use Sodeli\Http\Json;
use Sodeli\Http\Middleware\AuthenticateMiddleware;
use Sodeli\Sync\Change;
use Sodeli\Sync\SharedPages;
use Sodeli\Sync\ShareLinks;
use Sodeli\Sync\Spaces;

/**
 * A page's links, which show it, or edit it too where editable. Every member of its space sees them; owners and editors make and revoke them, readers get
 * 403 "read-only". 404 for a space the user isn't a member of.
 *
 * GET /api/spaces/{space}/links?page=<id>: {links: [{id, createdAt, createdBy, editable}]}, newest first.
 * POST /api/spaces/{space}/links {page, editable?}: a new link, {id, url}, on this server's own address; its url shows
 * this once. It only shows the pages unless `editable` is true.
 * 422 "invalid" on `page` for a page the space doesn't have, or has in the trash. 409 "encrypted" for a page of an
 * encrypted space that isn't `plain`: the device rewrites it and its subpages in plaintext first.
 * DELETE /api/spaces/{space}/links/{id}: revokes one, which then leads nowhere.
 */
final readonly class ShareLinksAction
{
    public function __construct(
        private Spaces $spaces,
        private ShareLinks $links,
        private SharedPages $pages,
        private Encryption $encryption,
    ) {}

    /** @param array{space: string, id?: string} $args */
    public function __invoke(ServerRequestInterface $request, ResponseInterface $response, array $args): ResponseInterface
    {
        $user = AuthenticateMiddleware::user($request);
        $spaceId = $args['space'];
        $role = preg_match(Spaces::ID, $spaceId) === 1 ? $this->spaces->role($spaceId, $user->id) : null;
        if ($role === null) {
            throw new ClientError($request, 404, 'not-found');
        }
        if ($request->getMethod() === 'GET') {
            $page = $request->getQueryParams()['page'] ?? null;
            if (!is_string($page) || preg_match(Change::RECORD, $page) !== 1) {
                throw new ClientError($request, 422, 'invalid', 'page');
            }

            return Json::respond($response, ['links' => $this->links->forPage($spaceId, $page)]);
        }
        if (!$role->canWrite()) {
            throw new ClientError($request, 403, 'read-only');
        }
        if ($request->getMethod() === 'DELETE') {
            if (!$this->links->delete($spaceId, (int) ($args['id'] ?? 0))) {
                throw new ClientError($request, 404, 'not-found');
            }

            return $response->withStatus(204);
        }

        $input = Input::of($request);
        $page = $input->string('page', 64);
        $editable = $input->optionalBool('editable') ?? false;
        if (preg_match(Change::RECORD, $page) !== 1 || $this->pages->records($spaceId, $page) === null) {
            throw new ClientError($request, 422, 'invalid', 'page');
        }
        if ($this->encryption->isEncrypted($spaceId) && !$this->pages->isPlain($spaceId, $page)) {
            throw new ClientError($request, 409, 'encrypted');
        }
        $link = $this->links->create($spaceId, $page, $user->id, $editable);
        $uri = $request->getUri();

        return Json::respond($response, ['id' => $link['id'], 'url' => "{$uri->getScheme()}://{$uri->getAuthority()}/shared/{$link['token']}"], 201);
    }
}
