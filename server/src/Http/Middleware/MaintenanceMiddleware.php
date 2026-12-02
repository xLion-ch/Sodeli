<?php

declare(strict_types=1);

namespace Sodeli\Http\Middleware;

use Psr\Http\Message\ResponseFactoryInterface;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Server\MiddlewareInterface;
use Psr\Http\Server\RequestHandlerInterface;
use Sodeli\Http\Json;
use Sodeli\Paths;

/**
 * While an update migrates a release that asks for a pause (Update\Manifest::$maintenance), the API answers 503
 * "maintenance" with Retry-After, which the app's sync retries. Except what carries the update on or watches it: the
 * cron, the admin's update routes, and /api/health.
 */
final readonly class MaintenanceMiddleware implements MiddlewareInterface
{
    private const array OPEN = ['/api/health', '/api/cron', '/api/reminders/run', '/api/admin/server', '/api/auth/me'];

    public function __construct(
        private Paths $paths,
        private ResponseFactoryInterface $responses,
    ) {}

    public function process(ServerRequestInterface $request, RequestHandlerInterface $handler): ResponseInterface
    {
        $path = $request->getUri()->getPath();
        if (!is_file($this->paths->maintenance()) || in_array($path, self::OPEN, true) || str_starts_with($path, '/api/admin/update/')) {
            return $handler->handle($request);
        }

        return Json::respond($this->responses->createResponse(), ['error' => 'maintenance'], 503)->withHeader('Retry-After', '30');
    }
}
