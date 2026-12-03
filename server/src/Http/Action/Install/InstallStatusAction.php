<?php

declare(strict_types=1);

namespace Sodeli\Http\Action\Install;

use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Sodeli\Http\Json;
use Sodeli\Install\InstallCode;

/**
 * GET /api/setup without config.php: the server needs installing, and isn't configured yet, which the app's installer
 * starts with. Makes the install code (var/install-code-…) for the admin to read by FTP.
 */
final readonly class InstallStatusAction
{
    public function __construct(private InstallCode $code) {}

    public function __invoke(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        $this->code->ensure();

        return Json::respond($response, ['needed' => true, 'configured' => false]);
    }
}
