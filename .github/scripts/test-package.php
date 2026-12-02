<?php

declare(strict_types=1);

// Tests a release's server package as an admin uses it, against an empty MySQL database: CI's server-package-test job
// runs it. Plain PHP, with curl, zip and sodium.
//
//   php .github/scripts/test-package.php <sodeli-server-<version>.zip> [<the previous release's zip>]
//
// 1. Unpacks the package, serves it with PHP's built-in server through its loader, runs the installer through its API
//    and makes the admin. Checks /api/health, that var/ isn't served, that the server could update itself, and that
//    cron.php runs the cron.
// 2. With the previous release's package: installs that one the same way, then updates it to this one, from a feed of
//    its own signed with a key made here (config.php's update_feed and update_key), as the admin's settings do.
//
// The database: SODELI_TEST_DB_HOST, _PORT, _NAME, _USER and _PASSWORD, or CI's MySQL service.

[, $package, $previous] = $argv + [null, null, null];
if (!is_string($package) || !is_file($package)) {
    fwrite(STDERR, "Usage: php test-package.php <package zip> [<previous release's package zip>]\n");
    exit(2);
}
$database = [
    'host' => getenv('SODELI_TEST_DB_HOST') ?: '127.0.0.1',
    'port' => (int) (getenv('SODELI_TEST_DB_PORT') ?: 3306),
    'name' => getenv('SODELI_TEST_DB_NAME') ?: 'sodeli_test',
    'user' => getenv('SODELI_TEST_DB_USER') ?: 'sodeli',
    'password' => getenv('SODELI_TEST_DB_PASSWORD') ?: 'sodeli',
];
$work = sys_get_temp_dir() . '/sodeli-package-' . bin2hex(random_bytes(4));
mkdir($work, 0o777, true);
$version = (string) preg_replace('/^sodeli-server-(.+)\.zip$/', '$1', basename($package));
$failures = 0;

function check(bool $ok, string $what): void
{
    global $failures;
    echo ($ok ? '  ok  ' : '  FAIL ') . $what . "\n";
    if (!$ok) {
        $failures++;
    }
}

function emptyDatabase(array $database): void
{
    $pdo = new PDO("mysql:host={$database['host']};port={$database['port']};dbname={$database['name']}", $database['user'], $database['password']);
    $pdo->exec('SET FOREIGN_KEY_CHECKS = 0');
    foreach ($pdo->query('SHOW TABLES')->fetchAll(PDO::FETCH_COLUMN) as $table) {
        $pdo->exec("DROP TABLE `{$table}`");
    }
}

function unpackZip(string $zip, string $folder): void
{
    mkdir($folder, 0o777, true);
    $archive = new ZipArchive();
    if ($archive->open($zip) !== true || !$archive->extractTo($folder)) {
        throw new RuntimeException("Can't unpack {$zip}");
    }
    $archive->close();
}

/** Serves an installation with PHP's built-in server, through its loader; answers its address. */
function serve(string $root, array $environment = []): array
{
    $socket = stream_socket_server('tcp://127.0.0.1:0');
    $name = (string) stream_socket_get_name($socket, false);
    fclose($socket);
    $port = (int) substr($name, strrpos($name, ':') + 1);
    $process = proc_open([PHP_BINARY, '-S', "127.0.0.1:{$port}", '-t', 'public', 'public/index.php'], [1 => ['file', '/dev/null', 'w'], 2 => ['file', "{$root}/../server-{$port}.log", 'w']], $pipes, $root, $environment + ['PATH' => (string) getenv('PATH')]);
    for ($i = 0; $i < 50 && @fsockopen('127.0.0.1', $port) === false; $i++) {
        usleep(100_000);
    }

    return ["http://127.0.0.1:{$port}", $process];
}

/** @return array{status: int, body: string, json: mixed} */
function call(string $method, string $url, ?array $json = null, ?string $token = null): array
{
    $curl = curl_init($url);
    $headers = ['Accept: application/json'];
    if ($token !== null) {
        $headers[] = "Authorization: Bearer {$token}";
    }
    if ($json !== null) {
        $headers[] = 'Content-Type: application/json';
        curl_setopt($curl, CURLOPT_POSTFIELDS, json_encode($json));
    }
    curl_setopt_array($curl, [CURLOPT_CUSTOMREQUEST => $method, CURLOPT_HTTPHEADER => $headers, CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 60]);
    $body = (string) curl_exec($curl);

    return ['status' => (int) curl_getinfo($curl, CURLINFO_RESPONSE_CODE), 'body' => $body, 'json' => json_decode($body, true)];
}

/** Installs through the installer's API, as the app does, and makes the admin: answers the admin's token. */
function install(string $url, string $root, array $database): ?string
{
    call('GET', "{$url}/api/setup");
    $code = strtok((string) @file_get_contents("{$root}/var/install-code"), "\n");
    check(is_string($code) && strlen($code) === 29, 'the install code is in var/install-code');
    $served = call('GET', "{$url}/var/install-code");
    check(!str_contains($served['body'], (string) $code), "var/ isn't served");
    $config = call('POST', "{$url}/api/setup/config", ['code' => $code, 'database' => $database, 'mail' => null, 'cronToken' => str_repeat('c', 40), 'updates' => 'notify']);
    check(($config['json']['written'] ?? null) === true, 'the installer writes config.php: ' . $config['body']);
    $admin = call('POST', "{$url}/api/setup", ['code' => $code, 'email' => 'admin@example.com', 'name' => 'Admin', 'password' => 'a long password', 'deviceName' => 'CI']);
    check($admin['status'] === 201, 'the admin is made: ' . $admin['body']);
    check(!is_file("{$root}/var/install-code"), 'the install code is gone');

    return is_string($admin['json']['token'] ?? null) ? $admin['json']['token'] : null;
}

echo "Sodeli {$version}, installed fresh\n";
emptyDatabase($database);
$root = "{$work}/fresh";
unpackZip($package, $root);
[$url, $server] = serve($root, ['SODELI_UPDATE_FEED' => "file://{$work}/no-feed"]);
$health = call('GET', "{$url}/api/health");
check(($health['json']['version'] ?? null) === $version, "/api/health answers {$version}: {$health['body']}");
check(str_contains(call('GET', "{$url}/")['body'], '<div id="root">'), 'the app is served at /');
check(str_contains(call('GET', "{$url}/config.example.php")['body'], '<div id="root">'), 'files outside public/ are not served');
$token = install($url, $root, $database);
$status = call('GET', "{$url}/api/admin/server", null, $token);
check(($status['json']['version'] ?? null) === $version, 'the admin sees the version');
check(array_key_exists('obstacle', $status['json'] ?? []) && $status['json']['obstacle'] === null, 'it can update itself: ' . json_encode($status['json']['obstacle'] ?? null));
$cron = proc_open([PHP_BINARY, "{$root}/cron.php", $url], [1 => ['pipe', 'w'], 2 => ['pipe', 'w']], $pipes, $work, ['SODELI_UPDATE_FEED' => "file://{$work}/no-feed", 'PATH' => (string) getenv('PATH')]);
$answer = (string) stream_get_contents($pipes[1]);
$errors = (string) stream_get_contents($pipes[2]);
check(proc_close($cron) === 0 && is_int(json_decode($answer, true)['reminders'] ?? null), "cron.php runs the cron: {$answer}{$errors}");
proc_terminate($server);

if (is_string($previous) && is_file($previous)) {
    $from = (string) preg_replace('/^sodeli-server-(.+)\.zip$/', '$1', basename($previous));
    echo "Sodeli {$from}, updated to {$version}\n";
    emptyDatabase($database);
    $root = "{$work}/updated";
    unpackZip($previous, $root);
    $feed = "{$work}/feed";
    mkdir($feed);
    copy($package, "{$feed}/" . basename($package));
    $manifest = (string) file_get_contents(dirname($package) . '/sodeli-server.json');
    file_put_contents("{$feed}/sodeli-server.json", $manifest);
    $pair = sodium_crypto_sign_keypair();
    file_put_contents("{$feed}/sodeli-server.json.sig", base64_encode(sodium_crypto_sign_detached($manifest, sodium_crypto_sign_secretkey($pair))));
    [$url, $server] = serve($root);
    $token = install($url, $root, $database);
    // config.php names the feed and the key, which only the tests do.
    $config = require "{$root}/config.php";
    $config['update_feed'] = "file://{$feed}";
    $config['update_key'] = base64_encode(sodium_crypto_sign_publickey($pair));
    file_put_contents("{$root}/config.php", '<?php return ' . var_export($config, true) . ";\n");
    $checked = call('POST', "{$url}/api/admin/update/check", null, $token);
    check(($checked['json']['available']['version'] ?? null) === $version, "it finds {$version}: {$checked['body']}");
    $step = call('POST', "{$url}/api/admin/update/start", null, $token);
    for ($i = 0; $i < 30 && ($step['json']['state'] ?? null) !== null && $step['json']['state']['step'] !== 'failed'; $i++) {
        $step = call('POST', "{$url}/api/admin/update/step", null, $token);
    }
    check(($step['json']['state'] ?? null) === null, 'the update is done: ' . json_encode($step['json']['state'] ?? null));
    $health = call('GET', "{$url}/api/health");
    check(($health['json']['version'] ?? null) === $version, "/api/health answers {$version} now: {$health['body']}");
    $status = call('GET', "{$url}/api/admin/server", null, $token);
    check(($status['json']['previous'] ?? null) === $from, "{$from} is kept to go back to");
    check(call('GET', "{$url}/api/auth/me", null, $token)['status'] === 200, 'the admin is still logged in');
    proc_terminate($server);
}

exec('rm -rf ' . escapeshellarg($work));
echo $failures === 0 ? "All good.\n" : "{$failures} failed.\n";
exit($failures === 0 ? 0 : 1);
