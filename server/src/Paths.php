<?php

declare(strict_types=1);

namespace Sodeli;

/**
 * Where the server's files are. The only place that knows the layout, so tests can point it at a temporary folder.
 *
 * An installation's root holds config.php, var/ (its data) and versions/, a folder per version of the server's code,
 * of which var/current names the one that runs (public/index.php, the loader). A version's folder holds src/, vendor/,
 * migrations/, ui/ (the app's build) and VERSION. In development and in the tests, server/ is both: no versions/, and
 * the code beside config.php.
 */
final readonly class Paths
{
    /** The version's folder: the root, unless the server runs from versions/<version>/. */
    public string $code;

    public function __construct(
        public string $root,
        ?string $code = null,
    ) {
        $this->code = $code ?? $root;
    }

    /**
     * config.php, in the root, unless the environment's SODELI_CONFIG names another: the end-to-end tests' (app/e2e),
     * which a web request can't set.
     */
    public function config(): string
    {
        $override = getenv('SODELI_CONFIG');

        return is_string($override) && $override !== '' ? $override : $this->root . '/config.php';
    }

    /** The app's single-file build, which the server package copies from app/dist/index.html. */
    public function ui(): string
    {
        return $this->code . '/ui/index.html';
    }

    /** The web app's service worker, which the server package copies from app/dist/sw.js. */
    public function serviceWorker(): string
    {
        return $this->code . '/ui/sw.js';
    }

    /**
     * A file the server package copies beside the build from app/dist/, such as the web app's manifest or an icon.
     * Only names that AppFileAction lists come here.
     */
    public function uiFile(string $name): string
    {
        return $this->code . '/ui/' . $name;
    }

    /** The build, gzipped, kept for as long as it is the build (Http\Action\UiAction). */
    public function uiCache(): string
    {
        return $this->root . '/var/ui-cache';
    }

    public function migrations(): string
    {
        return $this->code . '/migrations';
    }

    /** The version this code is, which the server package writes. Absent in development. */
    public function version(): string
    {
        return $this->code . '/VERSION';
    }

    /** The folder of every installed version, each in a folder named as it: versions/0.3.140/. */
    public function versions(): string
    {
        return $this->root . '/versions';
    }

    /** Whether this is an installation that updates itself: it runs from versions/, not from a repository's server/. */
    public function isInstallation(): bool
    {
        return $this->code !== $this->root && dirname($this->code) === $this->versions();
    }

    /** The server's data, outside the document root. Updates never change it. */
    public function var(): string
    {
        return $this->root . '/var';
    }

    /** Files in pages, a folder per space. */
    public function files(): string
    {
        return $this->root . '/var/files';
    }

    /** The backup the cron makes each hour (Backup\HourlyBackup), which BackupDav serves. */
    public function backup(): string
    {
        return $this->root . '/var/backup';
    }

    /** CalDAV's requests and answers, while config.php's caldav.record is on (CalDav\Recorder). */
    public function calDavRecordings(): string
    {
        return $this->root . '/var/caldav';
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

    /** The key that seals the accounts' second-factor secrets in the database (Account\SecretKey), made on first use. */
    public function secretKey(): string
    {
        return $this->root . '/var/secret-key';
    }

    /**
     * The files that hold the code that unlocks the installer, for whoever can read the server's files
     * (Install\InstallCode): var/install-code-<random>, so that nobody finds it by its name where var/ is served after
     * all; and var/install-code, as servers named it before. Sorted.
     *
     * @return list<string>
     */
    public function installCodes(): array
    {
        $files = glob($this->root . '/var/install-code-*');
        $files = array_values(array_filter($files === false ? [] : $files, static fn(string $file): bool => (bool) preg_match('/\/install-code-[\w-]+$/', $file)));
        sort($files);

        return is_file($this->root . '/var/install-code') ? [...$files, $this->root . '/var/install-code'] : $files;
    }

    /** A new name for the install code's file, as installCodes() finds it. */
    public function newInstallCode(): string
    {
        return $this->root . '/var/install-code-' . bin2hex(random_bytes(16));
    }

    /** The installer's failed attempts at the code, by address (Install\InstallCode). */
    public function installFailures(): string
    {
        return $this->root . '/var/install-failures.json';
    }

    /** Which version runs, and which ran before it, each the name of a folder in versions/ (the loader reads them). */
    public function current(): string
    {
        return $this->root . '/var/current';
    }

    public function previous(): string
    {
        return $this->root . '/var/previous';
    }

    /** While it exists, the API answers 503: an update migrates what the running version would write meanwhile. */
    public function maintenance(): string
    {
        return $this->root . '/var/maintenance';
    }

    /** The updater's files: its setting, its state, its lock, its log and its download (Update\Updater). */
    public function updates(): string
    {
        return $this->root . '/var/update';
    }

    /** When the cron last called /api/cron. */
    public function cronLastRun(): string
    {
        return $this->root . '/var/cron-last-run';
    }

    /** When the cron last called /api/cron with its token in the address, which works no more (Http\Action\CronAction). */
    public function cronTokenInAddress(): string
    {
        return $this->root . '/var/cron-token-in-address';
    }
}
