<?php

declare(strict_types=1);

namespace Sodeli\Http\Action;

use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Slim\Psr7\Stream;
use Sodeli\Account\Encryption;
use Sodeli\Config;
use Sodeli\Http\ClientError;
use Sodeli\Http\Json;
use Sodeli\Http\Middleware\AuthenticateMiddleware;
use Sodeli\Sync\Files;
use Sodeli\Sync\FileTrash;
use Sodeli\Sync\Role;
use Sodeli\Sync\Spaces;

/**
 * A file in a space's pages.
 *
 * PUT /api/spaces/{space}/files/{file}: stores the file, its contents the request's body as they are, its type the
 * Content-Type, and its name X-File-Name, percent-encoded as UTF-8. Answers {stored}: false when the space had it
 * already, which leaves it as it was. 404 for a space the user isn't a member of, 403 "read-only" for a reader, 413
 * "too-large" beyond config.php's size per file, and 413 "no-room" when it doesn't fit in what's left of the account's
 * total or the server's, with "account" or "server" as its field.
 *
 * PUT with `X-Replace: 1` replaces a file the space has, its contents, name and type, as its owner's device rewrites it
 * encrypted or in plaintext: only for the space's owner, 403 "not-owner" for others, and only while
 * their account's encryption isn't off, 409 "state". 404 for a file the space doesn't have; 413 "too-large" as above.
 *
 * DELETE /api/spaces/{space}/files/{file}: deletes a file in the trash now (FileTrash), and answers 204. 409 "in-use"
 * for one that isn't in the trash, 403 "read-only" for a reader.
 *
 * GET /api/spaces/{space}/files/{file}: the file's contents, with its type in X-File-Type and its name in X-File-Name, always as an attachment
 * of type application/octet-stream, so that nothing uploaded ever runs as a page of the server's. The app makes it
 * into what it shows itself. 404 for a space the user isn't a member of, or a file it doesn't have (yet).
 */
final readonly class FileAction
{
    public function __construct(
        private Spaces $spaces,
        private Files $files,
        private Config $config,
        private FileTrash $trash,
        private Encryption $encryption,
    ) {}

    /** @param array{space: string, file: string} $args */
    public function __invoke(ServerRequestInterface $request, ResponseInterface $response, array $args): ResponseInterface
    {
        $user = AuthenticateMiddleware::user($request);
        $spaceId = $args['space'];
        $id = $args['file'];
        $role = preg_match(Spaces::ID, $spaceId) === 1 ? $this->spaces->role($spaceId, $user->id) : null;
        if ($role === null || preg_match(Files::ID, $id) !== 1) {
            throw new ClientError($request, 404, 'not-found');
        }

        if ($request->getMethod() === 'GET') {
            return self::send($request, $response, $this->files, $spaceId, $id);
        }

        if (!$role->canWrite()) {
            throw new ClientError($request, 403, 'read-only');
        }
        if ($request->getMethod() === 'DELETE') {
            return match ($this->trash->delete($spaceId, $id)) {
                true => $response->withStatus(204),
                false => throw new ClientError($request, 404, 'not-found'),
                null => throw new ClientError($request, 409, 'in-use'),
            };
        }
        if ($request->getHeaderLine('X-Replace') === '1') {
            return $this->replace($request, $response, $role, $user->id, $spaceId, $id);
        }
        if ($this->files->find($spaceId, $id) !== null) {
            return Json::respond($response, ['stored' => false]);
        }
        $maxFile = $this->config->files->maxFileBytes ?? PHP_INT_MAX;
        [$room, $full] = $this->room($user->id);
        $length = $request->getHeaderLine('Content-Length');
        if (is_numeric($length) && (int) $length > $maxFile) {
            throw new ClientError($request, 413, 'too-large');
        }
        if (is_numeric($length) && (int) $length > $room) {
            throw new ClientError($request, 413, 'no-room', $full);
        }
        $stored = $this->files->store(
            $spaceId,
            $id,
            self::name($request->getHeaderLine('X-File-Name')),
            self::type($request->getHeaderLine('Content-Type')),
            $request->getBody(),
            min($maxFile, $room),
            $user->id,
            AuthenticateMiddleware::deviceId($request),
        );
        if ($stored === null) {
            throw $room < $maxFile ? new ClientError($request, 413, 'no-room', $full) : new ClientError($request, 413, 'too-large');
        }
        if ($stored) {
            $this->trash->uploaded($spaceId, $id);
        }
        $this->trash->purge();

        return Json::respond($response, ['stored' => $stored]);
    }

    private function replace(ServerRequestInterface $request, ResponseInterface $response, Role $role, int $userId, string $spaceId, string $id): ResponseInterface
    {
        if ($role !== Role::Owner) {
            throw new ClientError($request, 403, 'not-owner');
        }
        if (!$this->encryption->isRewriting($userId)) {
            throw new ClientError($request, 409, 'state');
        }
        // Sealing adds a few bytes, which the limit per file allows for; the account's total doesn't count them.
        $maxFile = ($this->config->files->maxFileBytes ?? PHP_INT_MAX - 64) + 64;
        $replaced = $this->files->replace(
            $spaceId,
            $id,
            self::name($request->getHeaderLine('X-File-Name')),
            self::type($request->getHeaderLine('Content-Type')),
            $request->getBody(),
            $maxFile,
        );

        return match ($replaced) {
            true => Json::respond($response, ['stored' => true]),
            false => throw new ClientError($request, 404, 'not-found'),
            null => throw new ClientError($request, 413, 'too-large'),
        };
    }

    /**
     * How many bytes the user may still upload, and which total limits that: "account" or "server".
     *
     * @return array{int, string}
     */
    private function room(int $userId): array
    {
        $limits = $this->config->files;
        $account = $limits->maxAccountBytes === null ? PHP_INT_MAX : $limits->maxAccountBytes - $this->files->accountBytes($userId);
        $server = $limits->maxServerBytes === null ? PHP_INT_MAX : $limits->maxServerBytes - $this->files->serverBytes();

        return $account <= $server ? [max(0, $account), 'account'] : [max(0, $server), 'server'];
    }

    /**
     * Answers a file's contents, as an attachment of type application/octet-stream, sandboxed, with its type and name
     * apart, so that nothing uploaded ever runs as a page of the server's. 404 when it isn't there.
     */
    public static function send(ServerRequestInterface $request, ResponseInterface $response, Files $files, string $spaceId, string $id): ResponseInterface
    {
        $file = $files->find($spaceId, $id);
        $handle = $file === null ? false : @fopen($files->path($spaceId, $id), 'rb');
        if ($file === null || $handle === false) {
            throw new ClientError($request, 404, 'not-found');
        }
        $ascii = preg_replace('/[^A-Za-z0-9._ -]/', '_', $file['name']) ?? 'file';

        return $response
            ->withBody(new Stream($handle))
            ->withHeader('Content-Type', Files::OCTET_STREAM)
            ->withHeader('Content-Length', (string) $file['size'])
            ->withHeader('Content-Disposition', "attachment; filename=\"{$ascii}\"; filename*=UTF-8''" . rawurlencode($file['name']))
            ->withHeader('X-File-Type', $file['type'])
            ->withHeader('X-File-Name', rawurlencode($file['name']))
            ->withHeader('Cache-Control', 'private, no-cache')
            ->withHeader('Content-Security-Policy', "default-src 'none'; sandbox");
    }

    /** The file's name, as the device sent it: 1 to 255 characters of UTF-8 without control characters, else "file". */
    private static function name(string $header): string
    {
        $name = trim(rawurldecode($header));
        if ($name === '' || !mb_check_encoding($name, 'UTF-8') || mb_strlen($name) > 255 || preg_match('/\p{Cc}/u', $name) === 1) {
            return 'file';
        }

        return $name;
    }

    /** The file's type, lowercase and without parameters, if it's a valid one. */
    private static function type(string $header): string
    {
        $type = strtolower(trim(explode(';', $header, 2)[0]));

        return preg_match(Files::TYPE, $type) === 1 ? $type : Files::OCTET_STREAM;
    }
}
