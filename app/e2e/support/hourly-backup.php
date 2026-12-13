<?php

declare(strict_types=1);

// Makes the hourly backup of the end-to-end tests' server at once, as the cron would each hour
// (Sodeli\Backup\HourlyBackup), into server/var/backup/, which development's server shares: web/backup.spec.ts
// deletes it before and after. With SODELI_CONFIG naming the tests' config.php, never the database of config.php.

use Sodeli\Account\SecretKey;
use Sodeli\Account\TwoFactor;
use Sodeli\Backup\HourlyBackup;
use Sodeli\Backup\ServerBackup;
use Sodeli\Config;
use Sodeli\Database\ConnectionFactory;
use Sodeli\Paths;

$server = dirname(__DIR__, 3) . '/server';
require $server . '/vendor/autoload.php';

$file = getenv('SODELI_CONFIG');
if (!is_string($file) || !str_contains($file, '/e2e/')) {
    fwrite(STDERR, "SODELI_CONFIG must name the end-to-end tests' config.php\n");
    exit(1);
}
$pdo = ConnectionFactory::create(Config::fromFile($file)->db);
$paths = new Paths($server);
$result = (new HourlyBackup(new ServerBackup($pdo), $paths, new TwoFactor($pdo, SecretKey::load($paths))))->run(time() + 60);
if ($result !== 'done') {
    fwrite(STDERR, "The hourly backup answered {$result}\n");
    exit(1);
}
