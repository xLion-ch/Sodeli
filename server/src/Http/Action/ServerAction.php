<?php

declare(strict_types=1);

namespace Sodeli\Http\Action;

use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Sodeli\Http\Json;
use Sodeli\Update\ServerStatus;

/**
 * GET /api/admin/server, the admin's: the server's version, the update setting, a newer release the last check found,
 * the update under way or the last that failed, the previous version to go back to, a version uploaded by FTP, the
 * cron's last call, the update log and the requirements (Update\ServerStatus).
 */
final readonly class ServerAction
{
    public function __construct(private ServerStatus $status) {}

    public function __invoke(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        return Json::respond($response, $this->status->of($request));
    }
}
