<?php

declare(strict_types=1);

namespace Sodeli\Http\Action;

use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Sodeli\Account\Setup;
use Sodeli\Http\Json;

/**
 * GET /api/setup: whether the server still needs its admin, and whether config.php has a setup code to make one.
 */
final readonly class SetupStatusAction
{
    public function __construct(private Setup $setup) {}

    public function __invoke(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        return Json::respond($response, ['needed' => $this->setup->isNeeded(), 'configured' => $this->setup->isConfigured()]);
    }
}
