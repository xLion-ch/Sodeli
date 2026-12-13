<?php

declare(strict_types=1);

namespace Sodeli\Http\Action;

use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Sodeli\Account\Passwords;
use Sodeli\Http\ClientError;
use Sodeli\Http\Input;
use Sodeli\Http\Json;
use Sodeli\Http\Middleware\AuthenticateMiddleware;
use Sodeli\Sync\Change;
use Sodeli\Sync\SharedPages;
use Sodeli\Sync\ShareLinks;
use Sodeli\Sync\Spaces;

/**
 * A page's links, which show it, or edit it too where editable. Every member of its space sees them; owners and
 * editors make, change and revoke them, readers get 403 "read-only". 404 for a space the user isn't a member of.
 *
 * GET /api/spaces/{space}/links?page=<id>: {links: [{id, createdAt, createdBy, editable, expiresAt, protected}]},
 * newest first, those that ended too; `expiresAt` is ISO 8601, `protected` whether it asks for a password.
 * POST /api/spaces/{space}/links {page, editable?, expiresAt?, password?}: a new link, {id, url}, on this server's own
 * address; its url shows this once. It only shows the pages unless `editable` is true. It ends at `expiresAt`
 * (milliseconds since 1970), a year from now at most (ShareLinks::MAX_AHEAD), and asks for `password` first where
 * given. Older apps send null, or nothing, for never, and may send an end years ahead: those end a year from now.
 * 422 "invalid" on `page` for a page the space doesn't have, or has in the trash.
 * PUT /api/spaces/{space}/links/{id} {expiresAt?, password?}: changes each that the body names: a new end, as POST
 * takes it; a new password, or null for none, which either way ends every unlock (ShareLinks).
 * DELETE /api/spaces/{space}/links/{id}: revokes one, which then leads nowhere.
 *
 * 422 "invalid" on `expiresAt` for a time past, on `password` for one shorter than MIN_PASSWORD.
 * `expiresAt`, `password` and PUT from API level 3 on.
 */
final readonly class ShareLinksAction
{
    public const int MIN_PASSWORD = 8;

    public function __construct(
        private Spaces $spaces,
        private ShareLinks $links,
        private SharedPages $pages,
        private Passwords $passwords,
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
        if ($request->getMethod() === 'PUT') {
            $changes = [];
            if ($input->has('expiresAt')) {
                $changes['expiresAt'] = $this->expiresAt($request, $input);
            }
            if ($input->has('password')) {
                $changes['passwordHash'] = $this->passwordHash($request, $input);
            }
            if (!$this->links->update($spaceId, (int) ($args['id'] ?? 0), $changes)) {
                throw new ClientError($request, 404, 'not-found');
            }

            return $response->withStatus(204);
        }
        $page = $input->string('page', 64);
        $editable = $input->optionalBool('editable') ?? false;
        $expiresAt = $this->expiresAt($request, $input);
        $passwordHash = $this->passwordHash($request, $input);
        if (preg_match(Change::RECORD, $page) !== 1 || $this->pages->records($spaceId, $page) === null) {
            throw new ClientError($request, 422, 'invalid', 'page');
        }
        $link = $this->links->create($spaceId, $page, $user->id, $editable, $expiresAt, $passwordHash);
        $uri = $request->getUri();

        return Json::respond($response, ['id' => $link['id'], 'url' => "{$uri->getScheme()}://{$uri->getAuthority()}/shared/{$link['token']}"], 201);
    }

    /**
     * `expiresAt`, in milliseconds since 1970, ahead of now. A year from now for none, and for one beyond: up to the
     * end of the day a year ahead, in any time zone, it stays as chosen.
     */
    private function expiresAt(ServerRequestInterface $request, Input $input): int
    {
        $expiresAt = $input->has('expiresAt') ? $input->nullableInt('expiresAt') : null;
        $now = new \DateTimeImmutable();
        $millis = static fn(\DateTimeImmutable $time): int => (int) $time->format('Uv');
        if ($expiresAt !== null && $expiresAt <= $millis($now)) {
            throw new ClientError($request, 422, 'invalid', 'expiresAt');
        }
        $latest = $now->add(new \DateInterval(ShareLinks::MAX_AHEAD));

        return $expiresAt === null || $expiresAt > $millis($latest->modify('+2 days')) ? $millis($latest) : $expiresAt;
    }

    /** `password`'s hash, or null for none. */
    private function passwordHash(ServerRequestInterface $request, Input $input): ?string
    {
        if (!$input->has('password') || $input->nullableRaw('password', 1024) === null) {
            return null;
        }

        return $this->passwords->hash($input->password('password', self::MIN_PASSWORD));
    }
}
