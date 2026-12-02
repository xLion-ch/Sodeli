<?php

declare(strict_types=1);

namespace Sodeli\Update;

use Sodeli\Database\Migrator;
use Sodeli\Paths;

/**
 * Updates the server from its releases (ReleaseFeed), a bounded step at a time, since a webspace cuts requests short:
 * the cron (/api/cron) and the admin's settings (/api/admin/update/step) both call step() until it's done. Its state is
 * in var/update/state.json, and a lock (var/update/lock) keeps two requests from working on it at once.
 *
 * 1. download: the package into var/update/download/, carried on across steps (Range);
 * 2. verify: its size and SHA-256 against the signed manifest;
 * 3. unpack: its versions/<version>/ into versions/<version>.partial/, a few hundred entries per step, and its loader
 *    (public/index.php) and cron.php into var/update/;
 * 4. check: every file against the version's files.sha256; then the folder is renamed to versions/<version>/;
 * 5. migrate: the running version's Migrator applies the new version's migrations. Migrations only add, so the running
 *    version works on the newer schema meanwhile; a release whose manifest asks for it pauses the API (Paths::maintenance);
 * 6. switch: var/previous names the running version, var/current the new one, and the loader and cron.php are replaced
 *    if they changed (cron.php also written where an older release didn't bring it);
 * 7. tidy: the download, their copies and every version but the current and the previous one go.
 *
 * A version uploaded by FTP into versions/ instead, whole, starts at check (startFolder). Whatever fails ends the
 * update where it is, keeps the running version, and is logged; the next start begins anew.
 *
 * @phpstan-type State array{step: string, version: string, source: string, manifest: string|null, position: int, error?: string, failedAt?: string, startedAt?: string}
 */
final readonly class Updater
{
    /** How often the cron checks for a release, at most, plus up to an hour at random so servers don't all ask at once. */
    public const int CHECK_EVERY_SECONDS = 6 * 3600;

    /**
     * The files outside versions/ that an update replaces, the same from version to version: their copies' names in
     * var/update/, and their paths in the package and the installation.
     */
    private const array LOADERS = ['index.php' => 'public/index.php', 'cron.php' => 'cron.php'];

    /** Entries unpacked or files checked between two looks at the clock. */
    private const int BATCH = 50;

    public function __construct(
        private Paths $paths,
        private ReleaseFeed $feed,
        private UpdateLog $log,
        private \PDO $pdo,
    ) {}

    /** The version that runs: its VERSION file, or "dev" in a repository. */
    public function running(): string
    {
        $file = $this->paths->version();

        return is_file($file) ? trim((string) file_get_contents($file)) : 'dev';
    }

    /** Why this server can't update itself, or null when it can: "dev", "curl", "zip", "sodium", "not-writable". */
    public function obstacle(): ?string
    {
        return match (true) {
            !$this->paths->isInstallation() => 'dev',
            !function_exists('curl_init') => 'curl',
            !class_exists(\ZipArchive::class) => 'zip',
            !function_exists('sodium_crypto_sign_verify_detached') => 'sodium',
            !is_writable($this->paths->versions()) || !is_writable($this->paths->var()) => 'not-writable',
            default => null,
        };
    }

    /**
     * Asks the feed for the latest release, and keeps it as available when it's newer than the running version.
     *
     * @throws UpdateError
     */
    public function check(): ?Manifest
    {
        try {
            [$manifest, $json] = $this->feed->latest();
        } catch (UpdateError $error) {
            $this->writeJson('checked.json', ['at' => time(), 'error' => $error->error]);
            $this->log->add('error', 'check-failed', '', $error->getMessage());

            throw $error;
        }
        $known = $this->available();
        $newer = $this->isNewer($manifest->version);
        $this->writeJson('checked.json', ['at' => time(), 'error' => null]);
        if (!$newer) {
            @unlink($this->file('available.json'));

            return null;
        }
        if ($known?->version !== $manifest->version) {
            $this->writeJson('available.json', ['manifest' => $json, 'notified' => false]);
            $this->log->add('info', 'available', $manifest->version);
        }

        return $manifest;
    }

    /** The newer release the last check found, if it's still newer than the running version. */
    public function available(): ?Manifest
    {
        $data = $this->readJson('available.json');
        if (!is_string($data['manifest'] ?? null)) {
            return null;
        }
        try {
            $manifest = Manifest::parse($data['manifest']);
        } catch (UpdateError) {
            return null;
        }

        return $this->isNewer($manifest->version) ? $manifest : null;
    }

    /** Whether the admins heard of the available release; marks it so. */
    public function markNotified(): bool
    {
        $data = $this->readJson('available.json');
        if (!is_string($data['manifest'] ?? null) || ($data['notified'] ?? false) === true) {
            return false;
        }
        $this->writeJson('available.json', ['manifest' => $data['manifest'], 'notified' => true]);

        return true;
    }

    /** Whether the cron should check again. */
    public function isCheckDue(): bool
    {
        $at = $this->readJson('checked.json')['at'] ?? 0;
        $jitter = (int) hexdec(substr(hash('sha256', $this->paths->root), 0, 4)) % 3600;

        return !is_int($at) || time() - $at >= self::CHECK_EVERY_SECONDS + $jitter;
    }

    /** A newer version uploaded by FTP into versions/, whole as far as can be told without checking it. */
    public function uploadedFolder(): ?string
    {
        if (!$this->paths->isInstallation() || $this->isUnderWay()) {
            return null;
        }
        $found = null;
        foreach (glob($this->paths->versions() . '/*', GLOB_ONLYDIR) ?: [] as $folder) {
            $version = basename($folder);
            if (preg_match('/^[0-9]+\.[0-9]+\.[0-9]+$/', $version) === 1 && $this->isNewer($version)
                && is_file("{$folder}/files.sha256") && is_file("{$folder}/bootstrap.php")
                && trim((string) @file_get_contents("{$folder}/VERSION")) === $version
                && ($found === null || version_compare($version, $found, '>'))) {
                $found = $version;
            }
        }

        return $found;
    }

    /**
     * The update under way, or the last one that failed: its step, version and progress.
     *
     * @return State|null
     */
    public function state(): ?array
    {
        $state = $this->readJson('state.json');
        if (!is_string($state['step'] ?? null) || !is_string($state['version'] ?? null)) {
            return null;
        }

        return [
            'step' => $state['step'],
            'version' => $state['version'],
            'source' => is_string($state['source'] ?? null) ? $state['source'] : 'release',
            'manifest' => is_string($state['manifest'] ?? null) ? $state['manifest'] : null,
            'position' => is_int($state['position'] ?? null) ? $state['position'] : 0,
            ...(is_string($state['error'] ?? null) ? ['error' => $state['error']] : []),
            ...(is_string($state['failedAt'] ?? null) ? ['failedAt' => $state['failedAt']] : []),
        ];
    }

    public function isUnderWay(): bool
    {
        $step = $this->state()['step'] ?? null;

        return $step !== null && $step !== 'failed';
    }

    /** Starts installing the available release. @throws UpdateError "nothing", "busy", an obstacle */
    public function start(): void
    {
        $this->begin(function (): array {
            $manifest = $this->available() ?? throw new UpdateError('nothing');
            if ($manifest->problems() !== []) {
                throw new UpdateError($manifest->problems()[0]);
            }
            $json = $this->readJson('available.json')['manifest'] ?? null;

            return ['step' => 'download', 'version' => $manifest->version, 'source' => 'release', 'manifest' => is_string($json) ? $json : null, 'position' => 0];
        });
    }

    /** Starts switching to a version uploaded into versions/. @throws UpdateError "nothing", "busy" */
    public function startFolder(string $version): void
    {
        $this->begin(function () use ($version): array {
            if ($this->uploadedFolder() !== $version) {
                throw new UpdateError('nothing');
            }

            return ['step' => 'check', 'version' => $version, 'source' => 'folder', 'manifest' => null, 'position' => 0];
        });
    }

    /**
     * Carries the update on until it's done or $deadline (a Unix time) comes.
     *
     * @return bool whether it's done, or there was none
     */
    public function step(int $deadline): bool
    {
        return $this->locked(function () use ($deadline): bool {
            $state = $this->state();
            while ($state !== null && $state['step'] !== 'failed' && time() < $deadline) {
                try {
                    $state = $this->advance($state, $deadline);
                } catch (\Throwable $error) {
                    $code = $error instanceof UpdateError ? $error->error : 'failed';
                    $this->fail($state, $code, $error->getMessage());

                    return true;
                }
                if ($state === null) {
                    return true;
                }
                $this->writeJson('state.json', $state);
            }

            return $state === null || $state['step'] === 'failed';
        });
    }

    /** Goes back to the previous version. @throws UpdateError "nothing", "busy" */
    public function rollback(): void
    {
        $previous = $this->previous() ?? throw new UpdateError('nothing');
        $done = $this->locked(function () use ($previous): bool {
            if ($this->isUnderWay()) {
                return false;
            }
            $current = $this->running();
            $this->writeAtomically($this->paths->current(), $previous . "\n");
            $this->writeAtomically($this->paths->previous(), $current . "\n");
            $this->log->add('info', 'rolled-back', $previous, $current);

            return true;
        });
        if ($done !== true) {
            throw new UpdateError('busy');
        }
    }

    /** The version before the running one, while its folder is still there. */
    public function previous(): ?string
    {
        if (!$this->paths->isInstallation()) {
            return null;
        }
        $previous = is_file($this->paths->previous()) ? trim((string) file_get_contents($this->paths->previous())) : '';

        return preg_match('/^[0-9]+\.[0-9]+\.[0-9]+$/', $previous) === 1 && $previous !== $this->running()
            && is_file($this->paths->versions() . "/{$previous}/bootstrap.php") ? $previous : null;
    }

    /**
     * When the last check was, a Unix time, and how it went: null, or an UpdateError's code.
     *
     * @return array{at: int|null, error: string|null}
     */
    public function lastCheck(): array
    {
        $data = $this->readJson('checked.json');

        return ['at' => is_int($data['at'] ?? null) ? $data['at'] : null, 'error' => is_string($data['error'] ?? null) ? $data['error'] : null];
    }

    /** Whether $version is newer than the running one, and of the same major version. */
    public function isSameMajor(string $version): bool
    {
        return explode('.', $version)[0] === explode('.', $this->running())[0];
    }

    /**
     * One move of the update.
     *
     * @param State $state
     *
     * @return State|null the next state, null once done
     */
    private function advance(array $state, int $deadline): ?array
    {
        $version = $state['version'];
        $manifest = $state['manifest'] === null ? null : Manifest::parse($state['manifest']);
        $download = $this->file('download');
        $target = $this->paths->versions() . "/{$version}";
        $partial = $state['source'] === 'folder' ? $target : "{$target}.partial";

        switch ($state['step']) {
            case 'download':
                assert($manifest !== null);
                $this->makeFolder($download);
                $done = $this->feed->download($this->feed->packageUrl($manifest), "{$download}/{$manifest->package}", $manifest->size, $deadline);

                return $done ? ['step' => 'verify'] + $state : $state;

            case 'verify':
                assert($manifest !== null);
                $file = "{$download}/{$manifest->package}";
                if (!is_file($file) || filesize($file) !== $manifest->size || !hash_equals($manifest->sha256, (string) hash_file('sha256', $file))) {
                    @unlink($file);

                    throw new UpdateError('checksum', $manifest->package);
                }
                $this->removeTree($partial);

                return ['step' => 'unpack', 'position' => 0] + $state;

            case 'unpack':
                assert($manifest !== null);

                return $this->unpack($state, "{$download}/{$manifest->package}", $version, $partial, $deadline);

            case 'check':
                return $this->checkFiles($state, $partial, $target, $deadline);

            case 'migrate':
                if ($manifest?->maintenance === true) {
                    $this->writeAtomically($this->paths->maintenance(), $version . "\n");
                }
                $applied = (new Migrator($this->pdo, "{$target}/migrations"))->migrate();
                if ($applied !== []) {
                    $this->log->add('info', 'migrated', $version, implode(', ', $applied));
                }

                return ['step' => 'switch'] + $state;

            case 'switch':
                $running = $this->running();
                if ($running !== $version && is_dir($this->paths->versions() . "/{$running}")) {
                    $this->writeAtomically($this->paths->previous(), $running . "\n");
                }
                foreach (self::LOADERS as $name => $path) {
                    $copy = $this->file($name);
                    $installed = $this->paths->root . '/' . $path;
                    if (is_file($copy) && @file_get_contents($copy) !== @file_get_contents($installed)) {
                        $this->writeAtomically($installed, (string) file_get_contents($copy));
                    }
                }
                $this->writeAtomically($this->paths->current(), $version . "\n");
                @unlink($this->paths->maintenance());
                $this->log->add('info', 'installed', $version, $running);

                return ['step' => 'tidy'] + $state;

            case 'tidy':
                $this->removeTree($download);
                foreach (array_keys(self::LOADERS) as $name) {
                    @unlink($this->file($name));
                }
                $previous = is_file($this->paths->previous()) ? trim((string) file_get_contents($this->paths->previous())) : '';
                foreach (glob($this->paths->versions() . '/*', GLOB_ONLYDIR) ?: [] as $folder) {
                    if (!in_array(basename($folder), [$version, $previous], true)) {
                        $this->removeTree($folder);
                    }
                }
                @unlink($this->file('available.json'));
                @unlink($this->file('state.json'));

                return null;
        }

        throw new UpdateError('failed', "Unknown step {$state['step']}");
    }

    /**
     * @param State $state
     *
     * @return State
     */
    private function unpack(array $state, string $file, string $version, string $partial, int $deadline): array
    {
        $zip = new \ZipArchive();
        if ($zip->open($file, \ZipArchive::RDONLY) !== true) {
            throw new UpdateError('package-invalid', "Can't open {$file}");
        }
        $prefix = "versions/{$version}/";
        $position = $state['position'];
        try {
            while ($position < $zip->numFiles) {
                for ($end = min($zip->numFiles, $position + self::BATCH); $position < $end; $position++) {
                    $name = (string) $zip->getNameIndex($position);
                    $loader = array_search($name, self::LOADERS, true);
                    if (is_string($loader)) {
                        $to = $this->file($loader);
                    } elseif (str_starts_with($name, $prefix) && $name !== $prefix) {
                        $relative = substr($name, strlen($prefix));
                        if (!self::isSafe($relative)) {
                            throw new UpdateError('package-invalid', $name);
                        }
                        $to = "{$partial}/{$relative}";
                    } else {
                        continue;
                    }
                    if (str_ends_with($name, '/')) {
                        $this->makeFolder(rtrim($to, '/'));
                        continue;
                    }
                    $this->makeFolder(dirname($to));
                    $in = $zip->getStream($name);
                    $out = @fopen($to, 'wb');
                    if ($in === false || $out === false || stream_copy_to_stream($in, $out) === false) {
                        throw new UpdateError('not-writable', $to);
                    }
                    fclose($in);
                    fclose($out);
                }
                if (time() >= $deadline) {
                    return ['position' => $position] + $state;
                }
            }
        } finally {
            $zip->close();
        }
        if (!is_file("{$partial}/files.sha256")) {
            throw new UpdateError('package-invalid', "{$prefix}files.sha256 is missing");
        }

        return ['step' => 'check', 'position' => 0] + $state;
    }

    /**
     * @param State $state
     *
     * @return State
     */
    private function checkFiles(array $state, string $folder, string $target, int $deadline): array
    {
        $lines = file("{$folder}/files.sha256", FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES);
        if ($lines === false) {
            throw new UpdateError('files', 'files.sha256 is missing');
        }
        $position = $state['position'];
        for (; $position < count($lines); $position++) {
            if (preg_match('/^([0-9a-f]{64})  (.+)$/', $lines[$position], $match) !== 1 || !self::isSafe($match[2])) {
                throw new UpdateError('files', "files.sha256, line " . ($position + 1));
            }
            $file = "{$folder}/{$match[2]}";
            if (!is_file($file) || !hash_equals($match[1], (string) hash_file('sha256', $file))) {
                throw new UpdateError('files', $match[2]);
            }
            if ($position % self::BATCH === 0 && time() >= $deadline) {
                return ['position' => $position + 1] + $state;
            }
        }
        if (trim((string) @file_get_contents("{$folder}/VERSION")) !== $state['version']) {
            throw new UpdateError('files', 'VERSION');
        }
        if ($folder !== $target) {
            $this->removeTree($target);
            if (!rename($folder, $target)) {
                throw new UpdateError('not-writable', $target);
            }
        }

        return ['step' => 'migrate', 'position' => 0] + $state;
    }

    /**
     * @param callable(): State $state the update's first state
     *
     * @throws UpdateError
     */
    private function begin(callable $state): void
    {
        $obstacle = $this->obstacle();
        if ($obstacle !== null) {
            throw new UpdateError($obstacle);
        }
        $result = $this->locked(function () use ($state): ?UpdateError {
            if ($this->isUnderWay()) {
                return new UpdateError('busy');
            }
            try {
                $first = $state() + ['position' => 0, 'startedAt' => gmdate('Y-m-d\TH:i:s\Z')];
            } catch (UpdateError $error) {
                return $error;
            }
            $this->writeJson('state.json', $first);
            $this->log->add('info', 'started', $first['version']);

            return null;
        });
        if ($result === false) {
            throw new UpdateError('busy');
        }
        if ($result instanceof UpdateError) {
            throw $result;
        }
    }

    /** @param State $state */
    private function fail(array $state, string $code, string $detail): void
    {
        @unlink($this->paths->maintenance());
        $this->removeTree($this->paths->versions() . "/{$state['version']}.partial");
        $this->writeJson('state.json', ['step' => 'failed', 'error' => $code, 'failedAt' => $state['step']] + $state);
        $this->log->add('error', 'failed', $state['version'], "{$state['step']}: {$detail}");
    }

    /**
     * Runs $work under the lock; false when another request holds it.
     *
     * @template T
     *
     * @param callable(): T $work
     *
     * @return T|false
     */
    private function locked(callable $work): mixed
    {
        $this->makeFolder($this->paths->updates());
        $lock = fopen($this->file('lock'), 'c');
        if ($lock === false || !flock($lock, LOCK_EX | LOCK_NB)) {
            return false;
        }
        try {
            return $work();
        } finally {
            flock($lock, LOCK_UN);
            fclose($lock);
        }
    }

    private function isNewer(string $version): bool
    {
        $running = $this->running();

        return $running !== 'dev' && version_compare($version, $running, '>');
    }

    /** A relative path inside a version's folder: no "..", nothing absolute. */
    private static function isSafe(string $path): bool
    {
        return $path !== '' && !str_starts_with($path, '/') && !str_contains($path, '\\') && !str_contains($path, "\0")
            && !in_array('..', explode('/', $path), true);
    }

    private function file(string $name): string
    {
        return $this->paths->updates() . '/' . $name;
    }

    /** @return array<mixed> */
    private function readJson(string $name): array
    {
        $file = $this->file($name);
        $data = is_file($file) ? json_decode((string) file_get_contents($file), true) : null;

        return is_array($data) ? $data : [];
    }

    /** @param array<mixed> $data */
    private function writeJson(string $name, array $data): void
    {
        $this->makeFolder($this->paths->updates());
        $this->writeAtomically($this->file($name), json_encode($data, JSON_UNESCAPED_SLASHES) . "\n");
    }

    private function writeAtomically(string $file, string $contents): void
    {
        $temporary = $file . '.' . bin2hex(random_bytes(4));
        if (file_put_contents($temporary, $contents) === false || !rename($temporary, $file)) {
            @unlink($temporary);

            throw new UpdateError('not-writable', $file);
        }
    }

    private function makeFolder(string $folder): void
    {
        if (!is_dir($folder) && !@mkdir($folder, 0o775, true) && !is_dir($folder)) {
            throw new UpdateError('not-writable', $folder);
        }
    }

    private function removeTree(string $path): void
    {
        if (is_link($path) || is_file($path)) {
            @unlink($path);

            return;
        }
        if (!is_dir($path)) {
            return;
        }
        $items = new \RecursiveIteratorIterator(
            new \RecursiveDirectoryIterator($path, \FilesystemIterator::SKIP_DOTS),
            \RecursiveIteratorIterator::CHILD_FIRST,
        );
        foreach ($items as $item) {
            assert($item instanceof \SplFileInfo);
            $item->isDir() && !$item->isLink() ? @rmdir($item->getPathname()) : @unlink($item->getPathname());
        }
        @rmdir($path);
    }
}
