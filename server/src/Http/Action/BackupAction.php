<?php

declare(strict_types=1);

namespace Sodeli\Http\Action;

use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Sodeli\Backup\ServerBackup;
use Sodeli\Http\ClientError;
use Sodeli\Http\FreshConfirmation;
use Sodeli\Http\Json;
use Sodeli\Sync\Files;
use Sodeli\Sync\Spaces;

/**
 * The admin's backup of the whole server, which the app fetches a page at a time and writes into a ZIP.
 *
 * GET /api/admin/backup: {migrations, tables}, the schema's migrations and the tables, in the order to restore them.
 * GET /api/admin/backup/tables/{table}[?after=<JSON list>]: {rows, next}, a page of the table's rows after a primary
 * key (ServerBackup::rows()).
 * GET /api/admin/backup/files/{space}/{file}: a file's contents, as FileAction answers it, in the trash or not.
 *
 * Each needs a fresh confirmation (FreshConfirmation), else 403 "confirm-needed": the backup holds every account's
 * pages and the server's secrets, which an admin's device left logged in mustn't hand out.
 */
final readonly class BackupAction
{
    public function __construct(
        private ServerBackup $backup,
        private Files $files,
        private FreshConfirmation $confirmation,
    ) {}

    /** @param array{table?: string, space?: string, file?: string} $args */
    public function __invoke(ServerRequestInterface $request, ResponseInterface $response, array $args): ResponseInterface
    {
        $this->confirmation->require($request);
        if (isset($args['space'], $args['file'])) {
            if (preg_match(Spaces::ID, $args['space']) !== 1 || preg_match(Files::ID, $args['file']) !== 1) {
                throw new ClientError($request, 404, 'not-found');
            }

            return FileAction::send($request, $response, $this->files, $args['space'], $args['file']);
        }
        $table = $args['table'] ?? null;
        if ($table === null) {
            return Json::respond($response, ['migrations' => $this->backup->migrations(), 'tables' => array_keys(ServerBackup::TABLES)]);
        }
        if (!isset(ServerBackup::TABLES[$table])) {
            throw new ClientError($request, 404, 'not-found');
        }
        $after = $request->getQueryParams()['after'] ?? null;
        $key = null;
        if ($after !== null) {
            $key = is_string($after) ? json_decode($after, true) : null;
            if (!is_array($key) || !array_is_list($key) || count($key) !== count(ServerBackup::TABLES[$table])
                || array_filter($key, static fn(mixed $value): bool => !is_string($value)) !== []) {
                throw new ClientError($request, 422, 'invalid', 'after');
            }
            /** @var list<string> $key */
        }

        return Json::respond($response, $this->backup->rows($table, $key));
    }
}
