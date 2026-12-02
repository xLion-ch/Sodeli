<?php

declare(strict_types=1);

namespace Sodeli\Http\Action;

use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Slim\Exception\HttpNotFoundException;
use Sodeli\Http\ContentSecurityPolicy;
use Sodeli\Paths;

/**
 * Every GET outside /api: the bundled app (ui/index.html), whose client-side router takes the path from there.
 */
final readonly class UiAction
{
    public function __construct(private Paths $paths) {}

    public function __invoke(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        $path = $request->getUri()->getPath();
        if ($path === '/api' || str_starts_with($path, '/api/')) {
            throw new HttpNotFoundException($request);
        }

        $html = is_file($this->paths->ui()) ? file_get_contents($this->paths->ui()) : false;
        if ($html === false) {
            $response->getBody()->write('The app is not built: ui/index.html is missing.');

            return $response
                ->withStatus(503)
                ->withHeader('Content-Type', 'text/plain; charset=utf-8')
                ->withHeader('Cache-Control', 'no-store');
        }

        $response->getBody()->write($html);

        return $response
            ->withHeader('Content-Type', 'text/html; charset=utf-8')
            // Always the newest build after an update.
            ->withHeader('Cache-Control', 'no-cache')
            ->withHeader('Content-Security-Policy', ContentSecurityPolicy::forPage($html));
    }
}
