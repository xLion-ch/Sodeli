<?php

declare(strict_types=1);

// Empties the end-to-end tests' database and migrates it from scratch: app/e2e/support/helpers.ts runs it before
// every test, with SODELI_CONFIG naming the tests' config.php, so it never touches the database of config.php. The
// files of its spaces go too, from server/var/files/, which development's server shares: only those of its spaces.
// And it puts SODELI_INSTALL_CODE where the server keeps its install code, a file of server/var/ named install-code-…,
// for the setup.

use Sodeli\Config;
use Sodeli\Database\ConnectionFactory;
use Sodeli\Database\Migrator;
use Sodeli\Paths;

$server = dirname(__DIR__, 3) . '/server';
require $server . '/vendor/autoload.php';

$file = getenv('SODELI_CONFIG');
if (!is_string($file) || !str_contains($file, '/e2e/')) {
    fwrite(STDERR, "SODELI_CONFIG must name the end-to-end tests' config.php\n");
    exit(1);
}
$pdo = ConnectionFactory::create(Config::fromFile($file)->db);
$files = (new Paths($server))->files();
$spaces = in_array('spaces', $pdo->query('SHOW TABLES')?->fetchAll(PDO::FETCH_COLUMN) ?: [], true) ? $pdo->query('SELECT id FROM spaces') : false;
foreach ($spaces === false ? [] : $spaces->fetchAll(PDO::FETCH_COLUMN) as $space) {
    $folder = $files . '/' . basename((string) $space);
    if (!is_dir($folder)) {
        continue;
    }
    foreach (array_diff(scandir($folder) ?: [], ['.', '..']) as $name) {
        unlink($folder . '/' . $name);
    }
    rmdir($folder);
}
$pdo->exec('SET FOREIGN_KEY_CHECKS = 0');
$tables = $pdo->query('SHOW TABLES');
foreach ($tables === false ? [] : $tables->fetchAll(PDO::FETCH_COLUMN) as $table) {
    $pdo->exec('DROP TABLE `' . str_replace('`', '', (string) $table) . '`');
}
$pdo->exec('SET FOREIGN_KEY_CHECKS = 1');
(new Migrator($pdo, $server . '/migrations'))->migrate();

$code = getenv('SODELI_INSTALL_CODE');
if (is_string($code) && $code !== '') {
    foreach (glob($server . '/var/install-code*') ?: [] as $file) {
        unlink($file);
    }
    file_put_contents($server . '/var/install-code-of-the-end-to-end-tests', $code . "\n");
    @unlink($server . '/var/install-failures.json');
}
