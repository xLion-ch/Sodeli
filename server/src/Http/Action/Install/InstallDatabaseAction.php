<?php

declare(strict_types=1);

namespace Sodeli\Http\Action\Install;

use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Sodeli\Http\Input;
use Sodeli\Http\InstallGate;
use Sodeli\Http\Json;
use Sodeli\Install\DatabaseCheck;
use Sodeli\Install\InstallError;

/**
 * POST /api/setup/database {code, database}: whether the installer may use that database (Install\DatabaseCheck):
 * {ok: true, state: "empty"|"sodeli", version}, or {ok: false, error, detail}, what the database said.
 */
final readonly class InstallDatabaseAction
{
    public function __construct(private InstallGate $gate) {}

    public function __invoke(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        $input = Input::of($request);
        $this->gate->require($request, $input);
        $database = InstallInput::database($request, $input);
        try {
            return Json::respond($response, ['ok' => true, ...DatabaseCheck::check($database)]);
        } catch (InstallError $error) {
            return Json::respond($response, ['ok' => false, 'error' => $error->error, 'detail' => $error->detail]);
        }
    }
}
