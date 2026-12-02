<?php

declare(strict_types=1);

// The only entry point, and the loader: it runs the version of the server that var/current names, from
// versions/<version>/bootstrap.php, which serves the API at /api and the bundled app at every other path. It stays the
// same from version to version, so an update only adds a folder and rewrites var/current (Sodeli\Update\Updater).
//
// - A fresh installation has no var/current: the newest whole version in versions/ runs.
// - Without versions/, as in the repository (composer serve, the tests), the folder above public/ is the code.
// - When the current version fails to start with an Error (a ParseError, a class missing: its code is broken, not
//   config.php), and var/previous names another, the loader goes back to that one for good, writes why to the update
//   log, and has the browser ask again. An Exception (config.php unreadable, say) would fail any version: it is only
//   logged.

// PHP's built-in server (composer serve) serves the files in public/ itself.
if (PHP_SAPI === 'cli-server') {
    $uri = $_SERVER['REQUEST_URI'] ?? '/';
    $path = is_string($uri) ? parse_url($uri, PHP_URL_PATH) : null;
    if (is_string($path) && $path !== '/' && is_file(__DIR__ . $path)) {
        return false;
    }
}

(static function (string $root): void {
    $versions = $root . '/versions';
    $name = static function (string $file): ?string {
        $value = is_file($file) ? trim((string) file_get_contents($file)) : '';

        return preg_match('/^[0-9]+\.[0-9]+\.[0-9]+$/', $value) === 1 ? $value : null;
    };
    $whole = static fn(?string $version): bool => $version !== null && is_file("{$versions}/{$version}/bootstrap.php");

    if (!is_dir($versions)) {
        $code = $root;
        $previous = null;
    } else {
        $current = $name("{$root}/var/current");
        if (!$whole($current)) {
            $found = array_filter(
                array_map(static fn(string $file): string => basename(dirname($file)), glob("{$versions}/*/bootstrap.php") ?: []),
                static fn(string $version): bool => preg_match('/^[0-9]+\.[0-9]+\.[0-9]+$/', $version) === 1,
            );
            usort($found, static fn(string $a, string $b): int => version_compare($a, $b));
            $current = $found === [] ? null : end($found);
        }
        if ($current === null) {
            http_response_code(503);
            header('Content-Type: text/plain; charset=utf-8');
            echo "Sodeli isn't installed completely: versions/ holds no version of it.\n";

            return;
        }
        $code = "{$versions}/{$current}";
        $previous = $name("{$root}/var/previous");
        $previous = $previous !== $current && $whole($previous) ? $previous : null;
    }

    try {
        $boot = require $code . '/bootstrap.php';
        $handle = $boot instanceof \Closure ? $boot($root) : null;
        if (!$handle instanceof \Closure) {
            throw new \Error("{$code}/bootstrap.php answers no function");
        }
    } catch (\Error $error) {
        error_log("Sodeli: {$code} doesn't start: {$error}");
        if ($previous === null) {
            http_response_code(503);
            header('Content-Type: text/plain; charset=utf-8');
            echo "Sodeli doesn't start. The web server's error log has the details.\n";

            return;
        }
        $failed = basename($code);
        foreach (['current' => $previous, 'previous' => $failed] as $file => $version) {
            $temporary = "{$root}/var/{$file}." . bin2hex(random_bytes(4));
            file_put_contents($temporary, $version . "\n");
            rename($temporary, "{$root}/var/{$file}");
        }
        @mkdir("{$root}/var/update", 0o770, true);
        file_put_contents("{$root}/var/update/log.jsonl", json_encode([
            'at' => gmdate('Y-m-d\TH:i:s\Z'),
            'level' => 'error',
            'event' => 'fell-back',
            'version' => $failed,
            'detail' => $previous,
        ]) . "\n", FILE_APPEND | LOCK_EX);
        $method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
        if ($method === 'GET' || $method === 'HEAD') {
            header('Location: ' . (is_string($_SERVER['REQUEST_URI'] ?? null) ? $_SERVER['REQUEST_URI'] : '/'), true, 307);
        } else {
            http_response_code(503);
            header('Retry-After: 1');
        }

        return;
    } catch (\Throwable $exception) {
        error_log("Sodeli: {$exception}");
        http_response_code(500);
        header('Content-Type: text/plain; charset=utf-8');
        echo "Sodeli can't start. The web server's error log has the details.\n";

        return;
    }
    $handle();
})(dirname(__DIR__));
