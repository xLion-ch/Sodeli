<?php

declare(strict_types=1);

namespace Sodeli\Install;

use Psr\Http\Message\ServerRequestInterface;
use Sodeli\Paths;
use Sodeli\Update\ReleaseFeed;
use Sodeli\Update\UpdateError;

/**
 * What the webspace offers, for the installer and the admin's settings: each check an id the app names, a level
 * ("ok"; "warning": Sodeli runs, without something; "error": it doesn't) and what was found.
 *
 * Whether var/ is served, which only a browser can tell: probe() writes a file there, which the app then fetches
 * from the server's address. It must get the app, never the file.
 */
final readonly class Requirements
{
    public const string PHP = '8.3.0';
    private const int RECOMMENDED_UPLOAD_MB = 50;

    public function __construct(
        private Paths $paths,
        private ReleaseFeed $feed,
    ) {}

    /** @return list<array{id: string, level: 'ok'|'warning'|'error', value: string}> */
    public function check(ServerRequestInterface $request, bool $reachGitHub = true): array
    {
        $checks = [];
        $checks[] = self::item('php', version_compare(PHP_VERSION, self::PHP, '>='), 'error', PHP_VERSION);
        foreach (['pdo_mysql', 'json', 'openssl', 'mbstring'] as $extension) {
            $checks[] = self::item("extension.{$extension}", extension_loaded($extension), 'error');
        }
        $checks[] = self::item('https', self::isHttps($request), 'error', $request->getUri()->getScheme());
        $checks[] = self::item('var-writable', self::writable($this->paths->var()), 'error');
        $checks[] = self::item('config-writable', is_file($this->paths->config()) || self::writable(dirname($this->paths->config())), 'warning');
        foreach (['curl', 'zip', 'sodium'] as $extension) {
            $checks[] = self::item("extension.{$extension}", extension_loaded($extension), 'warning');
        }
        $checks[] = self::item('versions-writable', $this->paths->isInstallation() && self::writable($this->paths->versions()), 'warning');
        if ($reachGitHub) {
            try {
                [$latest] = $this->feed->latest(10);
                $checks[] = self::item('github', true, 'warning', $latest->version);
            } catch (UpdateError $error) {
                $checks[] = self::item('github', false, 'warning', $error->error);
            }
        }
        $upload = self::megabytes((string) ini_get('upload_max_filesize'));
        $post = self::megabytes((string) ini_get('post_max_size'));
        $smallest = min($upload ?? PHP_INT_MAX, $post ?? PHP_INT_MAX);
        $checks[] = self::item('upload-size', $smallest >= self::RECOMMENDED_UPLOAD_MB, 'warning', $smallest === PHP_INT_MAX ? '' : "{$smallest} MB");
        $time = (int) ini_get('max_execution_time');
        $checks[] = self::item('execution-time', $time === 0 || $time >= 30, 'warning', $time === 0 ? '' : "{$time} s");

        return $checks;
    }

    /**
     * @param 'warning'|'error' $failed the level when not $ok
     *
     * @return array{id: string, level: 'ok'|'warning'|'error', value: string}
     */
    private static function item(string $id, bool $ok, string $failed, string $value = ''): array
    {
        return ['id' => $id, 'level' => $ok ? 'ok' : $failed, 'value' => $value];
    }

    /**
     * Writes var/probe-<random> with random contents, for the browser to fetch from /var/probe-<random>.
     *
     * @return array{path: string, contents: string}
     */
    public function probe(): array
    {
        foreach (glob($this->paths->var() . '/probe-*') ?: [] as $old) {
            @unlink($old);
        }
        $name = 'probe-' . bin2hex(random_bytes(8));
        $contents = 'sodeli-probe-' . bin2hex(random_bytes(16));
        if (@file_put_contents($this->paths->var() . '/' . $name, $contents) === false) {
            throw new \RuntimeException("Can't write var/{$name}");
        }

        return ['path' => '/var/' . $name, 'contents' => $contents];
    }

    /** HTTPS, also behind a proxy that ends it; plain HTTP only on this computer. */
    public static function isHttps(ServerRequestInterface $request): bool
    {
        $uri = $request->getUri();

        return $uri->getScheme() === 'https'
            || strtolower($request->getHeaderLine('X-Forwarded-Proto')) === 'https'
            || in_array($uri->getHost(), ['localhost', '127.0.0.1', '[::1]', '::1'], true);
    }

    private static function writable(string $folder): bool
    {
        return is_dir($folder) && is_writable($folder);
    }

    /** "64M" as 64; null for no limit. */
    private static function megabytes(string $value): ?int
    {
        $value = trim($value);
        if ($value === '' || $value === '0' || $value === '-1') {
            return null;
        }
        $number = (float) $value;

        return (int) match (strtoupper(substr($value, -1))) {
            'G' => $number * 1024,
            'M' => $number,
            'K' => $number / 1024,
            default => $number / 1048576,
        };
    }
}
