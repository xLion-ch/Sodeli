<?php

declare(strict_types=1);

namespace Sodeli\Http\Action;

use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Sodeli\Api;
use Sodeli\Http\Json;
use Sodeli\Paths;

/**
 * GET /api/health: whether the server runs, which release, and which API it offers (Api::LEVEL). The app calls it,
 * and so do the package's tests. It doesn't touch the database, and answers in install mode too.
 */
final readonly class HealthAction
{
    public function __construct(private Paths $paths) {}

    public function __invoke(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        $version = is_file($this->paths->version()) ? trim((string) file_get_contents($this->paths->version())) : 'dev';

        return Json::respond($response, ['status' => 'ok', 'version' => $version, 'api' => Api::LEVEL]);
    }
}
