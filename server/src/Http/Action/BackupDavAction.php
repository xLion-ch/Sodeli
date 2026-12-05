<?php

declare(strict_types=1);

namespace Sodeli\Http\Action;

use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Slim\Psr7\Stream;
use Sodeli\Backup\BackupDav;
use Sodeli\CalDav\Dav;
use Sodeli\CalDav\Xml;

/**
 * The nightly backup by WebDAV, read-only, for a sync tool to fetch (Backup\BackupDav), behind BackupDavMiddleware:
 * OPTIONS, PROPFIND with Depth 0 or 1, GET and HEAD of its files. Every other method, any that would write, is 405.
 */
final readonly class BackupDavAction
{
    private const string ALLOW = 'OPTIONS, PROPFIND, GET, HEAD';

    public function __construct(private BackupDav $dav) {}

    public function __invoke(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        $method = $request->getMethod();
        if ($method === 'OPTIONS') {
            return $response->withHeader('Allow', self::ALLOW)->withHeader('DAV', '1');
        }
        if (!in_array($method, ['PROPFIND', 'GET', 'HEAD'], true)) {
            return $response->withStatus(405)->withHeader('Allow', self::ALLOW);
        }
        $resource = $this->dav->find($request->getUri()->getPath());
        if ($resource === null) {
            return $response->withStatus(404);
        }
        if ($method === 'PROPFIND') {
            $requested = Xml::requested(Xml::parse((string) $request->getBody()));
            $xml = new Xml();
            $xml->add($resource['href'], BackupDav::properties($resource), $requested);
            if ($resource['file'] === null && Dav::depth($request) === 1) {
                foreach ($this->dav->children($resource) as $child) {
                    $xml->add($child['href'], BackupDav::properties($child), $requested);
                }
            }

            return Dav::multistatus($response, $xml)->withHeader('DAV', '1');
        }
        if ($resource['file'] === null) {
            return $response->withStatus(405)->withHeader('Allow', 'OPTIONS, PROPFIND');
        }
        $stat = @stat($resource['file']);
        $handle = $stat === false ? false : @fopen($resource['file'], 'rb');
        if ($stat === false || $handle === false) {
            return $response->withStatus(404);
        }
        $etag = BackupDav::etag($stat['size'], $stat['mtime']);
        $response = $response
            ->withHeader('Content-Type', BackupDav::type($resource))
            ->withHeader('Content-Length', (string) $stat['size'])
            ->withHeader('ETag', $etag)
            ->withHeader('Last-Modified', gmdate('D, d M Y H:i:s \G\M\T', $stat['mtime']))
            ->withHeader('Cache-Control', 'private, no-cache')
            ->withHeader('Content-Security-Policy', "default-src 'none'; sandbox");
        if ($method === 'HEAD' || trim($request->getHeaderLine('If-None-Match')) === $etag) {
            fclose($handle);

            return $method === 'HEAD' ? $response : $response->withStatus(304)->withoutHeader('Content-Length');
        }

        return $response->withBody(new Stream($handle));
    }
}
