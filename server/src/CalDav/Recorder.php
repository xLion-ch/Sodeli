<?php

declare(strict_types=1);

namespace Sodeli\CalDav;

use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Sodeli\Config;
use Sodeli\Paths;

/**
 * Writes CalDAV's requests and their answers to var/caldav/, one file each, while config.php's caldav.record is on:
 * to see what a calendar app sends. A file is the request as text, with "{auth}" for its Authorization, then a line
 * "### Response" and the answer; tests replay such files (tests/CalDav/CalDavClientTest.php), the part before that
 * line, once their addresses are made placeholders.
 */
final readonly class Recorder
{
    public const string RESPONSE = '### Response';

    public function __construct(
        private Config $config,
        private Paths $paths,
    ) {}

    public function record(ServerRequestInterface $request, ResponseInterface $response): void
    {
        if (!$this->config->recordCalDav) {
            return;
        }
        $folder = $this->paths->calDavRecordings();
        if (!is_dir($folder) && !mkdir($folder, 0o700, true) && !is_dir($folder)) {
            return;
        }
        $uri = $request->getUri();
        $text = $request->getMethod() . ' ' . $uri->getPath() . ($uri->getQuery() === '' ? '' : '?' . $uri->getQuery()) . " HTTP/1.1\n";
        foreach ($request->getHeaders() as $name => $values) {
            $value = strtolower((string) $name) === 'authorization' ? '{auth}' : implode(', ', $values);
            if (strtolower((string) $name) !== 'cookie') {
                $text .= "{$name}: {$value}\n";
            }
        }
        $text .= "\n" . $request->getBody() . "\n" . self::RESPONSE . "\n";
        $text .= "HTTP/1.1 {$response->getStatusCode()} {$response->getReasonPhrase()}\n";
        foreach ($response->getHeaders() as $name => $values) {
            $text .= "{$name}: " . implode(', ', $values) . "\n";
        }
        $text .= "\n" . $response->getBody() . "\n";
        $name = (new \DateTimeImmutable('now', new \DateTimeZone('UTC')))->format('Ymd-His-u') . '-' . strtolower($request->getMethod()) . '.http';
        file_put_contents("{$folder}/{$name}", $text);
    }
}
