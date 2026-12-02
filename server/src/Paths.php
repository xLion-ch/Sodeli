<?php

declare(strict_types=1);

namespace Sodeli;

/**
 * Where the server's files are, relative to its root: the folder with src/, public/ and config.php. The only place
 * that knows the layout, so tests can point it at a temporary folder.
 */
final readonly class Paths
{
    public function __construct(public string $root) {}

    /**
     * config.php, beside src/, unless the environment's SODELI_CONFIG names another: the end-to-end tests' (app/e2e),
     * which a web request can't set.
     */
    public function config(): string
    {
        $override = getenv('SODELI_CONFIG');

        return is_string($override) && $override !== '' ? $override : $this->root . '/config.php';
    }

    /** The app's single-file build, which the deploy copies from app/dist/index.html. */
    public function ui(): string
    {
        return $this->root . '/ui/index.html';
    }

    /** The web app's service worker, which the deploy copies from app/dist/sw.js. */
    public function serviceWorker(): string
    {
        return $this->root . '/ui/sw.js';
    }

    /**
     * A file the deploy copies beside the build from app/dist/, such as the web app's manifest or an icon. Only names
     * that AppFileAction lists come here.
     */
    public function uiFile(string $name): string
    {
        return $this->root . '/ui/' . $name;
    }

    public function migrations(): string
    {
        return $this->root . '/migrations';
    }

    /** Files in pages, a folder per space, outside the document root. The deploy leaves var/ alone. */
    public function files(): string
    {
        return $this->root . '/var/files';
    }

    /** CalDAV's requests and answers, while config.php's caldav.record is on (CalDav\Recorder). */
    public function calDavRecordings(): string
    {
        return $this->root . '/var/caldav';
    }

    /** The deploy's one-time token: the SHA-256 of the token, in hex. */
    public function deployToken(): string
    {
        return $this->root . '/var/deploy-token';
    }

    /** A restore of the server under way: the SHA-256 of its token, in hex, while it lasts. */
    public function restoreToken(): string
    {
        return $this->root . '/var/restore-token';
    }

    /** The VAPID key the server sends Web Push with (Push\VapidKeys), made on first use. */
    public function pushKey(): string
    {
        return $this->root . '/var/push-key.pem';
    }

    /** The release's version, which the deploy writes. Absent in development. */
    public function version(): string
    {
        return $this->root . '/VERSION';
    }
}
