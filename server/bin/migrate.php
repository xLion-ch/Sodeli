<?php

declare(strict_types=1);

// Applies the pending migrations, where there is a shell: locally, and on hosts with SSH. Elsewhere the installer and
// the updates run them (Sodeli\Update\Updater), and the admin's setup.

use Sodeli\Config;
use Sodeli\Database\ConnectionFactory;
use Sodeli\Database\Migrator;
use Sodeli\Paths;

$code = dirname(__DIR__);
require $code . '/vendor/autoload.php';

// In an installation, this is versions/<version>/bin/, and config.php is two folders further up.
$paths = basename(dirname($code)) === 'versions' ? new Paths(dirname($code, 2), $code) : new Paths($code);
$config = Config::fromFile($paths->config());
$applied = (new Migrator(ConnectionFactory::create($config->db), $paths->migrations()))->migrate();

echo $applied === [] ? "Nothing to migrate.\n" : 'Applied: ' . implode(', ', $applied) . "\n";
