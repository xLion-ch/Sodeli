<?php

declare(strict_types=1);

namespace Sodeli\Http\Action;

use Psr\Container\ContainerInterface;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Slim\Exception\HttpForbiddenException;
use Slim\Exception\HttpNotFoundException;
use Sodeli\Database\Migrator;
use Sodeli\Deploy\DeployToken;
use Sodeli\Http\Json;
use Sodeli\Paths;

/**
 * POST /api/deploy/migrate, with "Authorization: Bearer <token>": runs the migrations after a deploy, since the host
 * offers FTP and no shell (.github/scripts/deploy-ftp.sh). 404 unless a deploy has just uploaded its token.
 */
final readonly class DeployMigrateAction
{
    public function __construct(
        private Paths $paths,
        private ContainerInterface $container,
    ) {}

    public function __invoke(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        $token = new DeployToken($this->paths->deployToken());
        if (!$token->isPending()) {
            throw new HttpNotFoundException($request);
        }
        $header = $request->getHeaderLine('Authorization');
        $bearer = str_starts_with($header, 'Bearer ') ? substr($header, 7) : '';
        if (!$token->consume($bearer)) {
            throw new HttpForbiddenException($request);
        }

        // Connects only now, so a wrong token never reaches the database.
        $migrator = $this->container->get(Migrator::class);
        assert($migrator instanceof Migrator);

        return Json::respond($response, ['applied' => $migrator->migrate()]);
    }
}
