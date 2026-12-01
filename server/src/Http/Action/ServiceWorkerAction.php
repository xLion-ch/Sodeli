<?php

declare(strict_types=1);

namespace Sodeli\Http\Action;

use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Slim\Exception\HttpNotFoundException;
use Sodeli\Paths;

/**
 * GET /sw.js: the web app's service worker (ui/sw.js), which keeps the page so that it opens without the server. At
 * the root, so that its scope is every path. Browsers check it for updates on every visit, so it isn't cached.
 */
final readonly class ServiceWorkerAction
{
    public function __construct(private Paths $paths) {}

    public function __invoke(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        $script = is_file($this->paths->serviceWorker()) ? file_get_contents($this->paths->serviceWorker()) : false;
        if ($script === false) {
            throw new HttpNotFoundException($request);
        }
        $response->getBody()->write($script);

        return $response
            ->withHeader('Content-Type', 'text/javascript; charset=utf-8')
            ->withHeader('Cache-Control', 'no-cache')
            ->withHeader('Content-Security-Policy', "default-src 'self'");
    }
}
