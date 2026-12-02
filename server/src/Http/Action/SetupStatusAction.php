<?php

declare(strict_types=1);

namespace Sodeli\Http\Action;

use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Sodeli\Account\Setup;
use Sodeli\Http\Json;
use Sodeli\Install\InstallCode;

/**
 * GET /api/setup: whether the server still needs its admin, and that it's configured (config.php is there: without
 * it, Install\InstallStatusAction answers). While it needs its admin, it makes the install code for the admin to read
 * by FTP.
 */
final readonly class SetupStatusAction
{
    public function __construct(
        private Setup $setup,
        private InstallCode $code,
    ) {}

    public function __invoke(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        $needed = $this->setup->isNeeded();
        if ($needed) {
            $this->code->ensure();
        }

        return Json::respond($response, ['needed' => $needed, 'configured' => true]);
    }
}
