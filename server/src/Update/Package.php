<?php

declare(strict_types=1);

namespace Sodeli\Update;

/**
 * Builds a release's server package, as CI does (bin/package.php), and the tests with a server of their own: a folder
 * like server/ with its production vendor/, and the app's build (app/dist/), into
 *
 *     sodeli-server-<version>.zip
 *       .htaccess, config.example.php    the installation's root
 *       cron.php                         the cron from the command line, for hosts that block their own calls
 *       public/.htaccess, public/index.php   the loader
 *       var/.htaccess                    "Require all denied", should the document root be set wrong
 *       versions/<version>/              bootstrap.php, src/, vendor/, migrations/, bin/, ui/, VERSION, files.sha256
 *
 * and its manifest, sodeli-server.json (Manifest), which the release job signs. files.sha256 lists every file of the
 * version's folder but itself, as sha256sum does, for the updater to check a folder is whole.
 */
final class Package
{
    /** What of the server goes into a version's folder. */
    private const array CODE = ['bootstrap.php', 'src', 'vendor', 'migrations', 'bin'];

    /** What of the app's build goes into its ui/. */
    private const array UI = ['index.html', 'sw.js', 'manifest.webmanifest', 'app-icons'];

    /**
     * @return array{zip: string, manifest: string} the files it wrote into $out
     */
    public static function build(string $server, string $ui, string $version, string $out, string $notes = ''): array
    {
        if (preg_match('/^[0-9]+\.[0-9]+\.[0-9]+$/', $version) !== 1) {
            throw new \InvalidArgumentException("Not a version: {$version}");
        }
        foreach ([...self::CODE, 'public/index.php', 'public/.htaccess', '.htaccess', 'cron.php', 'config.example.php', 'composer.json'] as $path) {
            if (!file_exists("{$server}/{$path}")) {
                throw new \RuntimeException("{$server}/{$path} is missing");
            }
        }
        if (!is_file("{$ui}/index.html")) {
            throw new \RuntimeException("{$ui}/index.html is missing: build the app first");
        }

        $prefix = "versions/{$version}/";
        /** @var array<string, string> $files the zip's paths, and where each comes from */
        $files = [];
        foreach (self::CODE as $path) {
            foreach (self::filesIn("{$server}/{$path}") as $file) {
                $files[$prefix . $path . substr($file, strlen("{$server}/{$path}"))] = $file;
            }
        }
        foreach (self::UI as $path) {
            foreach (file_exists("{$ui}/{$path}") ? self::filesIn("{$ui}/{$path}") : [] as $file) {
                $files[$prefix . 'ui/' . $path . substr($file, strlen("{$ui}/{$path}"))] = $file;
            }
        }
        ksort($files, SORT_STRING);
        $contents = [$prefix . 'VERSION' => $version . "\n"];
        $sums = '';
        foreach ($files as $path => $file) {
            $sums .= hash_file('sha256', $file) . '  ' . substr($path, strlen($prefix)) . "\n";
        }
        $sums .= hash('sha256', $contents[$prefix . 'VERSION']) . "  VERSION\n";
        $contents[$prefix . 'files.sha256'] = $sums;
        $contents['var/.htaccess'] = "# Sodeli's data: never served, should the document root be set to the folder above.\nRequire all denied\n";

        if (!is_dir($out) && !mkdir($out, 0o775, true) && !is_dir($out)) {
            throw new \RuntimeException("Can't make {$out}");
        }
        $name = "sodeli-server-{$version}.zip";
        $zipFile = "{$out}/{$name}";
        @unlink($zipFile);
        $zip = new \ZipArchive();
        if ($zip->open($zipFile, \ZipArchive::CREATE | \ZipArchive::EXCL) !== true) {
            throw new \RuntimeException("Can't write {$zipFile}");
        }
        foreach (['.htaccess', 'cron.php', 'config.example.php', 'public/.htaccess', 'public/index.php'] as $path) {
            $zip->addFile("{$server}/{$path}", $path);
        }
        foreach ($contents as $path => $text) {
            $zip->addFromString($path, $text);
        }
        foreach ($files as $path => $file) {
            $zip->addFile($file, $path);
        }
        if (!$zip->close()) {
            throw new \RuntimeException("Can't write {$zipFile}");
        }

        $composer = json_decode((string) file_get_contents("{$server}/composer.json"), true);
        $config = is_array($composer) && is_array($composer['config'] ?? null) ? $composer['config'] : [];
        $platform = is_array($config['platform'] ?? null) ? $config['platform'] : [];
        $php = is_string($platform['php'] ?? null) ? $platform['php'] : '8.3.0';
        $extensions = [];
        foreach (is_array($composer) && is_array($composer['require'] ?? null) ? array_keys($composer['require']) : [] as $requirement) {
            if (str_starts_with((string) $requirement, 'ext-')) {
                $extensions[] = substr((string) $requirement, 4);
            }
        }
        // The updater's own, which composer.json only suggests, since a server runs without updates.
        $extensions = array_values(array_unique([...$extensions, 'zip', 'sodium']));
        sort($extensions);
        $manifest = [
            'version' => $version,
            'php' => $php,
            'extensions' => $extensions,
            'package' => ['name' => $name, 'size' => (int) filesize($zipFile), 'sha256' => (string) hash_file('sha256', $zipFile)],
            'migrationFormat' => Manifest::MIGRATION_FORMAT,
            'maintenance' => false,
            'notes' => $notes,
        ];
        $manifestFile = "{$out}/sodeli-server.json";
        file_put_contents($manifestFile, json_encode($manifest, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES) . "\n");

        return ['zip' => $zipFile, 'manifest' => $manifestFile];
    }

    /** @return list<string> every file in $path, or $path itself, without the ones git or the tools leave */
    private static function filesIn(string $path): array
    {
        if (is_file($path)) {
            return [$path];
        }
        $files = [];
        $items = new \RecursiveIteratorIterator(new \RecursiveDirectoryIterator($path, \FilesystemIterator::SKIP_DOTS));
        foreach ($items as $item) {
            assert($item instanceof \SplFileInfo);
            if ($item->isFile() && !in_array($item->getFilename(), ['.DS_Store', '.gitkeep'], true)) {
                $files[] = $item->getPathname();
            }
        }
        sort($files, SORT_STRING);

        return $files;
    }
}
