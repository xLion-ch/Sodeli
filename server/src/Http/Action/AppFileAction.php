<?php

declare(strict_types=1);

namespace Sodeli\Http\Action;

use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Slim\Exception\HttpNotFoundException;
use Sodeli\Paths;

/**
 * GET /manifest.webmanifest and /app-icons/…: what makes the web app installable, from ui/ beside the build (app/public/,
 * which the server package copies there). Only the files listed here, by their exact paths, so nothing else in ui/ is served.
 * They change only with an update, so they are checked on every use rather than kept. Not /icons/, which Apache's
 * stock configuration aliases to its own directory-listing icons on many hosts, so requests there never reach Sodeli.
 */
final readonly class AppFileAction
{
    /** The paths served, and their types. */
    private const array FILES = [
        '/manifest.webmanifest' => 'application/manifest+json',
        '/app-icons/apple-touch-icon.png' => 'image/png',
        '/app-icons/icon-192.png' => 'image/png',
        '/app-icons/icon-512.png' => 'image/png',
    ];

    public function __construct(private Paths $paths) {}

    public function __invoke(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        $path = $request->getUri()->getPath();
        $type = self::FILES[$path] ?? null;
        $file = $this->paths->uiFile(ltrim($path, '/'));
        $content = $type !== null && is_file($file) ? file_get_contents($file) : false;
        if ($content === false) {
            throw new HttpNotFoundException($request);
        }
        $response->getBody()->write($content);

        return $response
            ->withHeader('Content-Type', $type)
            ->withHeader('Cache-Control', 'no-cache');
    }
}
