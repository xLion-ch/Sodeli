<?php

declare(strict_types=1);

namespace Sodeli\Http\Action\Install;

use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Sodeli\Http\Input;
use Sodeli\Http\InstallGate;
use Sodeli\Http\Json;
use Sodeli\Install\Requirements;

/**
 * POST /api/setup/check {code}: what the webspace offers (Install\Requirements), as {checks}, and {probe}: a file just
 * written into var/, which the app fetches from the address to see that var/ isn't served.
 */
final readonly class InstallCheckAction
{
    public function __construct(
        private InstallGate $gate,
        private Requirements $requirements,
    ) {}

    public function __invoke(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        $this->gate->require($request, Input::of($request));

        return Json::respond($response, ['checks' => $this->requirements->check($request), 'probe' => $this->requirements->probe()]);
    }
}
