<?php

declare(strict_types=1);

// Sodeli's installer in one file: upload it into the folder your domain points at, and open
// https://<your server>/sodeli-install.php. It downloads Sodeli's latest release from GitHub, checks that it's signed with
// Sodeli's key (below) and is the package signed, unpacks it, deletes itself, and opens Sodeli's installer, which asks
// for the install code, the database and the admin.
//
// Where it unpacks: when this file is in a folder named public/ (the domain points at public/), into the folder above;
// else into this folder, whose .htaccess then sends every request into public/. It works a step at a time, so that a
// webspace's time limit doesn't stop it, and keeps its work in .sodeli-install/ until it's done.
//
// The tests set another feed and a key of their own by the environment's SODELI_UPDATE_FEED and SODELI_UPDATE_KEY.

const SODELI_KEYS = [
    '8zywQ1ME8acWB69SpW7RbaRst0J66E64/xrZiFFZZEA=',
];
const SODELI_GITHUB = 'https://github.com/xLion-ch/Sodeli/releases';
const SODELI_PHP = '8.3.0';
const SODELI_SECONDS = 20;

/** @return array<string, string> this page's texts, in the browser's language */
function sodeli_texts(): array
{
    $texts = [
        'en' => [
            'title' => 'Install Sodeli',
            'intro' => 'This downloads the latest Sodeli from GitHub into this webspace, then opens its installer.',
            'php' => 'PHP 8.3 or later (this webspace has %s)',
            'curl' => 'PHP\'s curl extension',
            'zip' => 'PHP\'s zip extension',
            'sodium' => 'PHP\'s sodium extension',
            'writable' => 'PHP may write into %s',
            'missing' => 'This webspace lacks what the checks above mark. Upload the release\'s zip by FTP instead: github.com/xLion-ch/Sodeli/releases.',
            'installed' => 'Sodeli is here already. Delete this file, and open Sodeli.',
            'start' => 'Install Sodeli',
            'working' => 'Installing Sodeli … %s',
            'download' => 'downloading',
            'unpack' => 'unpacking',
            'failed' => 'That didn\'t work: %s',
            'again' => 'Try again',
            'open' => 'Open Sodeli',
        ],
        'de' => [
            'title' => 'Sodeli installieren',
            'intro' => 'Dies lädt das neuste Sodeli von GitHub auf diesen Webspace und öffnet dann seine Installation.',
            'php' => 'PHP 8.3 oder neuer (dieser Webspace hat %s)',
            'curl' => 'PHPs Erweiterung curl',
            'zip' => 'PHPs Erweiterung zip',
            'sodium' => 'PHPs Erweiterung sodium',
            'writable' => 'PHP darf in %s schreiben',
            'missing' => 'Diesem Webspace fehlt, was oben markiert ist. Lade stattdessen das ZIP des Release per FTP hoch: github.com/xLion-ch/Sodeli/releases.',
            'installed' => 'Sodeli ist schon hier. Lösche diese Datei und öffne Sodeli.',
            'start' => 'Sodeli installieren',
            'working' => 'Sodeli wird installiert … %s',
            'download' => 'herunterladen',
            'unpack' => 'entpacken',
            'failed' => 'Das hat nicht geklappt: %s',
            'again' => 'Nochmals versuchen',
            'open' => 'Sodeli öffnen',
        ],
        'fr' => [
            'title' => 'Installer Sodeli',
            'intro' => 'Ceci télécharge le dernier Sodeli depuis GitHub sur cet hébergement, puis ouvre son installation.',
            'php' => 'PHP 8.3 ou plus récent (cet hébergement a %s)',
            'curl' => 'L\'extension curl de PHP',
            'zip' => 'L\'extension zip de PHP',
            'sodium' => 'L\'extension sodium de PHP',
            'writable' => 'PHP peut écrire dans %s',
            'missing' => 'Il manque à cet hébergement ce que les vérifications ci-dessus signalent. Téléversez plutôt le ZIP de la version par FTP : github.com/xLion-ch/Sodeli/releases.',
            'installed' => 'Sodeli est déjà ici. Supprimez ce fichier et ouvrez Sodeli.',
            'start' => 'Installer Sodeli',
            'working' => 'Installation de Sodeli … %s',
            'download' => 'téléchargement',
            'unpack' => 'décompression',
            'failed' => 'Cela n\'a pas fonctionné : %s',
            'again' => 'Réessayer',
            'open' => 'Ouvrir Sodeli',
        ],
        'it' => [
            'title' => 'Installare Sodeli',
            'intro' => 'Questo scarica l\'ultimo Sodeli da GitHub su questo spazio web, poi apre la sua installazione.',
            'php' => 'PHP 8.3 o più recente (questo spazio web ha %s)',
            'curl' => 'L\'estensione curl di PHP',
            'zip' => 'L\'estensione zip di PHP',
            'sodium' => 'L\'estensione sodium di PHP',
            'writable' => 'PHP può scrivere in %s',
            'missing' => 'A questo spazio web manca ciò che le verifiche sopra segnalano. Carica invece lo ZIP della versione via FTP: github.com/xLion-ch/Sodeli/releases.',
            'installed' => 'Sodeli è già qui. Elimina questo file e apri Sodeli.',
            'start' => 'Installare Sodeli',
            'working' => 'Installazione di Sodeli … %s',
            'download' => 'download',
            'unpack' => 'decompressione',
            'failed' => 'Non ha funzionato: %s',
            'again' => 'Riprova',
            'open' => 'Apri Sodeli',
        ],
    ];
    $header = is_string($_SERVER['HTTP_ACCEPT_LANGUAGE'] ?? null) ? strtolower($_SERVER['HTTP_ACCEPT_LANGUAGE']) : '';
    foreach (explode(',', $header) as $part) {
        $language = substr(trim($part), 0, 2);
        if (isset($texts[$language])) {
            return $texts[$language];
        }
    }

    return $texts['en'];
}

/** The folder Sodeli goes into: the one above public/, or this one. */
function sodeli_target(): string
{
    return basename(__DIR__) === 'public' ? dirname(__DIR__) : __DIR__;
}

function sodeli_work(): string
{
    return sodeli_target() . '/.sodeli-install';
}

function sodeli_feed(): ?string
{
    $feed = getenv('SODELI_UPDATE_FEED');

    return is_string($feed) && $feed !== '' ? rtrim($feed, '/') : null;
}

/** @return array<string, mixed> */
function sodeli_state(): array
{
    $file = sodeli_work() . '/state.json';
    $state = is_file($file) ? json_decode((string) file_get_contents($file), true) : null;

    return is_array($state) ? array_filter($state, is_string(...), ARRAY_FILTER_USE_KEY) : [];
}

/** @param array<string, mixed> $state */
function sodeli_save(array $state): void
{
    file_put_contents(sodeli_work() . '/state.json', json_encode($state, JSON_UNESCAPED_SLASHES));
}

function sodeli_curl(string $url, int $timeout): CurlHandle
{
    $curl = curl_init($url);
    $local = sodeli_feed() !== null;
    if (defined('CURLOPT_PROTOCOLS_STR') && defined('CURLOPT_REDIR_PROTOCOLS_STR')) {
        curl_setopt($curl, constant('CURLOPT_PROTOCOLS_STR'), $local ? 'https,http,file' : 'https');
        curl_setopt($curl, constant('CURLOPT_REDIR_PROTOCOLS_STR'), $local ? 'https,http,file' : 'https');
    }
    curl_setopt_array($curl, [
        CURLOPT_FOLLOWLOCATION => true,
        CURLOPT_MAXREDIRS => 5,
        CURLOPT_CONNECTTIMEOUT => 10,
        CURLOPT_TIMEOUT => $timeout,
        CURLOPT_USERAGENT => 'Sodeli',
    ]);

    return $curl;
}

function sodeli_fetch(string $url): string
{
    $curl = sodeli_curl($url, 20);
    curl_setopt($curl, CURLOPT_RETURNTRANSFER, true);
    $body = curl_exec($curl);
    $status = (int) curl_getinfo($curl, CURLINFO_RESPONSE_CODE);
    if (!is_string($body) || !in_array($status, [0, 200], true) || strlen($body) > 65536) {
        throw new RuntimeException("{$url}: HTTP {$status}");
    }

    return $body;
}

/**
 * The latest release's manifest, once its signature verifies.
 *
 * @return array{version: string, php?: mixed, package: array{name: string, size: int, sha256: string}}
 */
function sodeli_manifest(): array
{
    $base = sodeli_feed() ?? SODELI_GITHUB . '/latest/download';
    $json = sodeli_fetch("{$base}/sodeli-server.json");
    $signature = base64_decode(trim(sodeli_fetch("{$base}/sodeli-server.json.sig")), true);
    $extra = getenv('SODELI_UPDATE_KEY');
    $verified = false;
    foreach ([...SODELI_KEYS, ...(is_string($extra) && $extra !== '' ? [$extra] : [])] as $key) {
        $public = base64_decode($key, true);
        if (is_string($signature) && strlen($signature) === SODIUM_CRYPTO_SIGN_BYTES && is_string($public)
            && strlen($public) === SODIUM_CRYPTO_SIGN_PUBLICKEYBYTES && sodium_crypto_sign_verify_detached($signature, $json, $public)) {
            $verified = true;
        }
    }
    if (!$verified) {
        throw new RuntimeException('sodeli-server.json isn\'t signed with Sodeli\'s key');
    }
    $manifest = json_decode($json, true);
    if (!is_array($manifest) || !is_string($manifest['version'] ?? null) || !is_array($manifest['package'] ?? null)
        || !is_string($manifest['package']['name'] ?? null) || preg_match('/^[A-Za-z0-9._-]+\.zip$/', $manifest['package']['name']) !== 1
        || !is_int($manifest['package']['size'] ?? null)
        || !is_string($manifest['package']['sha256'] ?? null) || preg_match('/^[0-9a-f]{64}$/', $manifest['package']['sha256']) !== 1) {
        throw new RuntimeException('sodeli-server.json isn\'t a release\'s manifest');
    }
    $php = is_string($manifest['php'] ?? null) ? $manifest['php'] : SODELI_PHP;
    if (version_compare(PHP_VERSION, $php, '<')) {
        throw new RuntimeException("Sodeli {$manifest['version']} needs PHP {$php}");
    }

    return ['version' => $manifest['version'], 'php' => $php, 'package' => $manifest['package']];
}

/** Carries the download on until it's complete or the deadline comes. */
function sodeli_download(string $url, string $file, int $size, int $deadline): bool
{
    clearstatcache(true, $file);
    $have = is_file($file) ? (int) filesize($file) : 0;
    if ($have >= $size) {
        return $have === $size;
    }
    $part = "{$file}.part";
    $out = fopen($part, 'wb');
    if ($out === false) {
        throw new RuntimeException("Can't write {$part}");
    }
    $curl = sodeli_curl($url, max(5, $deadline - time()));
    $local = str_starts_with($url, 'file:');
    if ($have > 0 && !$local) {
        curl_setopt($curl, CURLOPT_RANGE, "{$have}-");
    }
    curl_setopt($curl, CURLOPT_FILE, $out);
    $ok = curl_exec($curl) !== false;
    $errno = curl_errno($curl);
    $status = $local && $ok ? 200 : (int) curl_getinfo($curl, CURLINFO_RESPONSE_CODE);
    fclose($out);
    if (!$ok && $errno !== CURLE_OPERATION_TIMEDOUT || !in_array($status, [200, 206], true)) {
        @unlink($part);

        throw new RuntimeException("{$url}: HTTP {$status}, curl {$errno}");
    }
    if ($status === 206 && $have > 0) {
        file_put_contents($file, (string) file_get_contents($part), FILE_APPEND);
        unlink($part);
    } else {
        rename($part, $file);
    }
    clearstatcache(true, $file);

    return (int) filesize($file) === $size;
}

/** A path inside the package: no "..", nothing absolute. */
function sodeli_safe(string $path): bool
{
    return $path !== '' && !str_starts_with($path, '/') && !str_contains($path, '\\') && !str_contains($path, "\0")
        && !in_array('..', explode('/', rtrim($path, '/')), true);
}

/** @return 'working'|'done' */
function sodeli_step(int $deadline): string
{
    $work = sodeli_work();
    if (!is_dir($work)) {
        mkdir($work, 0o770, true);
        file_put_contents("{$work}/.htaccess", "Require all denied\n");
    }
    $state = sodeli_state();
    if (($state['phase'] ?? null) === null) {
        $state = ['phase' => 'download', 'manifest' => sodeli_manifest(), 'position' => 0];
        sodeli_save($state);
    }
    /** @var array{version: string, package: array{name: string, size: int, sha256: string}} $manifest */
    $manifest = $state['manifest'];
    $package = "{$work}/{$manifest['package']['name']}";
    if ($state['phase'] === 'download') {
        $url = sodeli_feed() === null
            ? SODELI_GITHUB . "/download/v{$manifest['version']}/{$manifest['package']['name']}"
            : sodeli_feed() . "/{$manifest['package']['name']}";
        if (!sodeli_download($url, $package, $manifest['package']['size'], $deadline)) {
            return 'working';
        }
        if (!hash_equals($manifest['package']['sha256'], (string) hash_file('sha256', $package))) {
            unlink($package);

            throw new RuntimeException('The download isn\'t the package signed');
        }
        $state['phase'] = 'unpack';
        sodeli_save($state);
    }
    $target = sodeli_target();
    $zip = new ZipArchive();
    if ($zip->open($package, ZipArchive::RDONLY) !== true) {
        throw new RuntimeException("Can't open {$package}");
    }
    $position = is_int($state['position'] ?? null) ? $state['position'] : 0;
    if ($position === 0 && is_file("{$target}/.htaccess") && !is_file("{$target}/.htaccess.before-sodeli")) {
        // The host's own .htaccess, kept aside.
        rename("{$target}/.htaccess", "{$target}/.htaccess.before-sodeli");
    }
    for (; $position < $zip->numFiles; $position++) {
        $name = (string) $zip->getNameIndex($position);
        if (!sodeli_safe($name)) {
            throw new RuntimeException("The package holds {$name}");
        }
        $to = "{$target}/{$name}";
        if (str_ends_with($name, '/')) {
            @mkdir($to, 0o775, true);
            continue;
        }
        if (!is_dir(dirname($to))) {
            mkdir(dirname($to), 0o775, true);
        }
        $in = $zip->getStream($name);
        $out = @fopen($to, 'wb');
        if ($in === false || $out === false || stream_copy_to_stream($in, $out) === false) {
            throw new RuntimeException("Can't write {$to}");
        }
        fclose($in);
        fclose($out);
        if ($position % 50 === 0 && time() >= $deadline) {
            $state['position'] = $position + 1;
            sodeli_save($state);
            $zip->close();

            return 'working';
        }
    }
    $zip->close();
    foreach (glob("{$work}/{,.}*", GLOB_BRACE) ?: [] as $file) {
        if (is_file($file)) {
            unlink($file);
        }
    }
    @rmdir($work);
    @unlink(__FILE__);

    return 'done';
}

/** @param list<array{string, bool}> $checks */
function sodeli_page(string $body, array $checks = [], bool $refresh = false): never
{
    $t = sodeli_texts();
    $e = static fn(string $text): string => htmlspecialchars($text, ENT_QUOTES);
    header('Content-Type: text/html; charset=utf-8');
    header('Cache-Control: no-store');
    $list = '';
    foreach ($checks as [$label, $ok]) {
        $list .= '<li class="' . ($ok ? 'ok' : 'no') . '">' . ($ok ? '✓' : '✗') . ' ' . $e($label) . '</li>';
    }
    echo '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">'
        . ($refresh ? '<meta http-equiv="refresh" content="0;url=?step=continue">' : '')
        . '<title>' . $e($t['title']) . '</title><style>body{font:16px/1.5 system-ui,sans-serif;max-width:36rem;margin:3rem auto;padding:0 16px;color:#222;background:#fff}'
        . 'h1{font-size:1.5rem}ul{list-style:none;padding:0}.ok{color:#2b8a3e}.no{color:#c92a2a}a.button{display:inline-block;background:#228be6;color:#fff;padding:.5rem 1rem;border-radius:4px;text-decoration:none}'
        . '@media (prefers-color-scheme:dark){body{color:#ddd;background:#1a1b1e}}</style></head><body><h1>' . $e($t['title']) . '</h1>'
        . ($list === '' ? '' : "<ul>{$list}</ul>") . $body . '</body></html>';
    exit;
}

$t = sodeli_texts();
$e = static fn(string $text): string => htmlspecialchars($text, ENT_QUOTES);
$target = sodeli_target();
$step = is_string($_GET['step'] ?? null) ? $_GET['step'] : '';

if (($step === '' || $step === 'start') && (is_dir("{$target}/versions") || is_file("{$target}/config.php")) && !is_dir(sodeli_work())) {
    sodeli_page('<p>' . $e($t['installed']) . '</p><p><a class="button" href="/">' . $e($t['open']) . '</a></p>');
}

if ($step === '') {
    $checks = [
        [sprintf($t['php'], PHP_VERSION), version_compare(PHP_VERSION, SODELI_PHP, '>=')],
        [$t['curl'], extension_loaded('curl')],
        [$t['zip'], extension_loaded('zip')],
        [$t['sodium'], extension_loaded('sodium')],
        [sprintf($t['writable'], $target), is_writable($target)],
    ];
    $ready = array_filter($checks, static fn(array $check): bool => !$check[1]) === [];
    sodeli_page('<p>' . $e($t['intro']) . '</p>' . ($ready
        ? '<p><a class="button" href="?step=start">' . $e($t['start']) . '</a></p>'
        : '<p>' . $e($t['missing']) . '</p>'), $checks);
}

try {
    if ($step === 'start' && is_dir(sodeli_work())) {
        // Anew: what an earlier attempt left goes.
        foreach (glob(sodeli_work() . '/{,.}*', GLOB_BRACE) ?: [] as $file) {
            if (is_file($file)) {
                unlink($file);
            }
        }
    }
    $limit = (int) ini_get('max_execution_time');
    $deadline = time() + ($limit > 0 ? min(SODELI_SECONDS, max(1, intdiv($limit * 2, 3))) : SODELI_SECONDS);
    if (sodeli_step($deadline) === 'done') {
        header('Location: /', true, 303);
        exit;
    }
    $phase = sodeli_state()['phase'] ?? 'download';
    sodeli_page('<p>' . $e(sprintf($t['working'], $t[$phase === 'unpack' ? 'unpack' : 'download'])) . '</p>', [], true);
} catch (Throwable $error) {
    sodeli_page('<p class="no">' . $e(sprintf($t['failed'], $error->getMessage())) . '</p><p><a class="button" href="?step=start">' . $e($t['again']) . '</a></p>');
}
