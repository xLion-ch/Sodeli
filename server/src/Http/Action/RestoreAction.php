<?php

declare(strict_types=1);

namespace Sodeli\Http\Action;

use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Sodeli\Account\SecretKey;
use Sodeli\Account\Setup;
use Sodeli\Backup\RestoreToken;
use Sodeli\Backup\ServerBackup;
use Sodeli\Http\ClientError;
use Sodeli\Http\Input;
use Sodeli\Http\InstallGate;
use Sodeli\Http\Json;
use Sodeli\Paths;
use Sodeli\Sync\Files;
use Sodeli\Sync\Spaces;

/**
 * Restoring the admin's backup onto an empty server, which the app does a request at a time.
 *
 * POST /api/setup/restore {code, migrations}: begins, while the server has no users (or a restore is under way, which
 * starts over, emptied), with the install code, as setup does, after migrating the database. The backup's migrations must be the server's:
 * 409 "schema-differs" otherwise. Answers {token}, for the requests that follow, in X-Restore-Token.
 * POST /api/setup/restore/rows {table, rows}: puts rows back into a table, in ServerBackup::TABLES' order.
 * PUT /api/setup/restore/files/{space}/{file}: a file's contents, the request's body.
 * POST /api/setup/restore/key {key}: the backup's key (Account\SecretKey), in place of the server's, so that the
 * second factors restored work.
 * POST /api/setup/restore/finish: ends the restore; the server is the backup's from now on, and the install code goes.
 *
 * Without a restore under way, or with a wrong token: 403 "no-restore".
 */
final readonly class RestoreAction
{
    public function __construct(
        private Setup $setup,
        private InstallGate $gate,
        private RestoreToken $token,
        private ServerBackup $backup,
        private Files $files,
        private Paths $paths,
    ) {}

    /** @param array{step?: string, space?: string, file?: string} $args */
    public function __invoke(ServerRequestInterface $request, ResponseInterface $response, array $args): ResponseInterface
    {
        $step = $args['step'] ?? null;
        if ($step === null && !isset($args['file'])) {
            return $this->begin($request, $response);
        }
        if (!$this->token->check($request->getHeaderLine('X-Restore-Token'))) {
            throw new ClientError($request, 403, 'no-restore');
        }
        if (isset($args['space'], $args['file'])) {
            if (preg_match(Spaces::ID, $args['space']) !== 1 || preg_match(Files::ID, $args['file']) !== 1) {
                throw new ClientError($request, 422, 'invalid', 'file');
            }
            $this->files->restore($args['space'], $args['file'], $request->getBody());

            return $response->withStatus(204);
        }
        if ($step === 'finish') {
            $this->token->finish();
            $this->setup->finish();

            return $response->withStatus(204);
        }

        $body = $request->getParsedBody();
        if ($step === 'key') {
            $key = is_array($body) ? ($body['key'] ?? null) : null;
            if (!is_string($key) || !SecretKey::restore($this->paths, $key)) {
                throw new ClientError($request, 422, 'invalid', 'key');
            }

            return $response->withStatus(204);
        }
        $table = is_array($body) ? ($body['table'] ?? null) : null;
        $rows = is_array($body) ? ($body['rows'] ?? null) : null;
        if (!is_string($table) || !isset(ServerBackup::TABLES[$table])) {
            throw new ClientError($request, 422, 'invalid', 'table');
        }
        if (!is_array($rows) || !array_is_list($rows) || array_filter($rows, static fn(mixed $row): bool => !is_array($row) || array_is_list($row) && $row !== []) !== []) {
            throw new ClientError($request, 422, 'invalid', 'rows');
        }
        /** @var list<array<string, mixed>> $rows */
        if (!$this->backup->insert($table, $rows)) {
            throw new ClientError($request, 422, 'invalid', 'rows');
        }

        return $response->withStatus(204);
    }

    private function begin(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        if (!$this->setup->isNeeded() && !$this->token->isPending()) {
            throw new ClientError($request, 409, 'setup-done');
        }
        $this->gate->require($request, Input::of($request));
        $this->setup->migrate();
        $body = $request->getParsedBody();
        $migrations = is_array($body) ? ($body['migrations'] ?? null) : null;
        if ($migrations !== $this->backup->migrations()) {
            throw new ClientError($request, 409, 'schema-differs');
        }
        if ($this->token->isPending()) {
            $this->backup->clear();
        }

        return Json::respond($response, ['token' => $this->token->begin()], 201);
    }
}
