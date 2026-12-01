<?php

declare(strict_types=1);

namespace Sodeli\Http\Action;

use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Sodeli\Http\Json;
use Sodeli\Paths;

/**
 * GET /api/health: whether the server runs, and which release. The deploy's smoke test and the app call it. It
 * doesn't touch the database.
 */
final readonly class HealthAction
{
    public function __construct(private Paths $paths) {}

    public function __invoke(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        $version = is_file($this->paths->version()) ? trim((string) file_get_contents($this->paths->version())) : 'dev';

        return Json::respond($response, ['status' => 'ok', 'version' => $version]);
    }
}
