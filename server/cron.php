<?php

declare(strict_types=1);

// The cron from the command line, for hosts that block their own calls to /api/cron (a firewall that refuses wget or
// curl, say): the host's scheduler runs
//
//     php cron.php https://<the server's address>
//
// every five minutes, from Sodeli's folder or with its path. It hands the loader (public/index.php) the request
// GET /api/cron with config.php's cron_token, as a cron service sends it, so the running version answers it as any
// other, and prints the answer: {reminders, sent, failed, emailed, update}. It exits with 1 when the answer isn't a
// success, so that the scheduler reports it. The address is the server's origin, which the reminders' emails link to
// and Web Push names the server by (Apple's push service wants https).
//
// It sits next to config.php, outside public/, so it is never served. Like the loader, it stays the same from version
// to version, and the updater replaces it when a release brings another (Sodeli\Update\Updater).

if (PHP_SAPI !== 'cli') {
    http_response_code(404);

    return;
}

(static function (string $root, mixed $argument): void {
    $origin = is_string($argument) ? rtrim($argument, '/') : '';
    $parts = parse_url($origin);
    if (!is_array($parts) || !in_array($parts['scheme'] ?? null, ['https', 'http'], true) || !isset($parts['host'])
        || isset($parts['path']) || isset($parts['query']) || isset($parts['user'])) {
        fwrite(STDERR, "Usage: php cron.php https://<the server's address>\n");
        exit(2);
    }
    $config = is_file("{$root}/config.php") ? require "{$root}/config.php" : null;
    // reminders_token is its name from before the cron did more than reminders.
    $token = is_array($config) ? ($config['cron_token'] ?? $config['reminders_token'] ?? null) : null;
    if (!is_string($token) || trim($token) === '') {
        fwrite(STDERR, "{$root}/config.php sets no cron_token.\n");
        exit(1);
    }

    $https = $parts['scheme'] === 'https';
    $port = $parts['port'] ?? ($https ? 443 : 80);
    $query = 'token=' . rawurlencode(trim($token));
    $_GET = ['token' => trim($token)];
    $_POST = [];
    $_COOKIE = [];
    $_SERVER = [
        'REQUEST_METHOD' => 'GET',
        'REQUEST_URI' => "/api/cron?{$query}",
        'QUERY_STRING' => $query,
        'SCRIPT_NAME' => '/index.php',
        'HTTP_HOST' => $parts['host'] . (isset($parts['port']) ? ":{$port}" : ''),
        'SERVER_NAME' => $parts['host'],
        'SERVER_PORT' => (string) $port,
        'HTTP_USER_AGENT' => 'Sodeli cron.php',
        'REMOTE_ADDR' => '127.0.0.1',
        'REQUEST_TIME' => time(),
        'REQUEST_TIME_FLOAT' => microtime(true),
    ] + ($https ? ['HTTPS' => 'on'] : []);

    ob_start();
    require "{$root}/public/index.php";
    $answer = (string) ob_get_clean();
    $status = http_response_code();
    echo $answer, str_ends_with($answer, "\n") ? '' : "\n";
    if (!is_int($status) || $status < 200 || $status >= 300) {
        fwrite(STDERR, 'Sodeli answered ' . (is_int($status) ? $status : 'nothing') . ".\n");
        exit(1);
    }
})(__DIR__, is_array($_SERVER['argv'] ?? null) ? $_SERVER['argv'][1] ?? null : null);
