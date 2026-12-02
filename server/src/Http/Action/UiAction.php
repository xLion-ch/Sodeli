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
 *
 * The build is megabytes, so it goes out as little as it can: with an ETag, so that the browser and the service
 * worker (app/public/sw.js) ask with If-None-Match and get a 304 while it's the same build, and gzipped for browsers
 * that take it (where PHP has zlib), from a copy in var/ui-cache/ made once per build.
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

        $hash = hash('sha256', $html);
        $etag = '"' . $hash . '"';
        $response = $response
            // Always the newest build after an update: the browser asks each time, and a 304 costs nothing.
            ->withHeader('Cache-Control', 'no-cache')
            ->withHeader('ETag', $etag)
            ->withHeader('Vary', 'Accept-Encoding')
            // On a 304 too: the browser takes its headers for those it keeps, and the middleware's would block the page.
            ->withHeader('Content-Security-Policy', ContentSecurityPolicy::forPage($html));

        if (self::matches($request->getHeaderLine('If-None-Match'), $hash)) {
            return $response->withStatus(304);
        }

        $response = $response->withHeader('Content-Type', 'text/html; charset=utf-8');
        if (function_exists('gzencode') && self::acceptsGzip($request->getHeaderLine('Accept-Encoding')) && !self::phpCompresses()) {
            $response->getBody()->write($this->gzipped($html, $hash));

            return $response->withHeader('Content-Encoding', 'gzip');
        }
        $response->getBody()->write($html);

        return $response;
    }

    /**
     * Whether If-None-Match names this build: "*", or its ETag, weak or not, and also as Apache's mod_deflate passes
     * it on after compressing the page itself ("<hash>-gzip").
     */
    private static function matches(string $ifNoneMatch, string $hash): bool
    {
        foreach (explode(',', $ifNoneMatch) as $tag) {
            $tag = trim($tag);
            if ($tag === '*') {
                return true;
            }
            if (str_starts_with($tag, 'W/')) {
                $tag = substr($tag, 2);
            }
            if ($tag === '"' . $hash . '"' || $tag === '"' . $hash . '-gzip"') {
                return true;
            }
        }

        return false;
    }

    private static function acceptsGzip(string $acceptEncoding): bool
    {
        foreach (explode(',', $acceptEncoding) as $coding) {
            $parts = array_map('trim', explode(';', $coding));
            if (strtolower($parts[0]) !== 'gzip') {
                continue;
            }
            foreach (array_slice($parts, 1) as $parameter) {
                if (preg_match('/^q\s*=\s*([0-9.]+)$/i', $parameter, $match) === 1 && (float) $match[1] <= 0.0) {
                    return false;
                }
            }

            return true;
        }

        return false;
    }

    /** Whether PHP gzips its output itself (zlib.output_compression), which would gzip the page twice. */
    private static function phpCompresses(): bool
    {
        $setting = strtolower(trim((string) ini_get('zlib.output_compression')));

        return !in_array($setting, ['', '0', 'off', 'false', 'no'], true);
    }

    /**
     * The build gzipped, from var/ui-cache/<hash>.html.gz, made there on the first request for it. Another build's
     * copy goes when this one's is made. Without a writable var/, the page is gzipped for each request.
     */
    private function gzipped(string $html, string $hash): string
    {
        $folder = $this->paths->uiCache();
        $file = $folder . '/' . $hash . '.html.gz';
        if (is_file($file)) {
            $cached = file_get_contents($file);
            if ($cached !== false && $cached !== '') {
                return $cached;
            }
        }

        $gzipped = gzencode($html, 6);
        if ($gzipped === false) {
            throw new \RuntimeException('The app could not be gzipped.');
        }
        if (is_dir($folder) || @mkdir($folder, 0o755, true)) {
            $temporary = $file . '.' . bin2hex(random_bytes(4)) . '.tmp';
            if (@file_put_contents($temporary, $gzipped) === strlen($gzipped) && @rename($temporary, $file)) {
                foreach (glob($folder . '/*.html.gz') ?: [] as $other) {
                    if ($other !== $file) {
                        @unlink($other);
                    }
                }
            } else {
                @unlink($temporary);
            }
        }

        return $gzipped;
    }
}
