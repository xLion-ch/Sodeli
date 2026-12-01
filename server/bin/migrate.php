<?php

declare(strict_types=1);

// Applies the pending migrations, where there is a shell: locally, and on hosts with SSH. The FTP deploy runs them
// through POST /api/deploy/migrate instead.

use Sodeli\Config;
use Sodeli\Database\ConnectionFactory;
use Sodeli\Database\Migrator;
use Sodeli\Paths;

$root = dirname(__DIR__);
require $root . '/vendor/autoload.php';

$paths = new Paths($root);
$config = Config::fromFile($paths->config());
$applied = (new Migrator(ConnectionFactory::create($config->db), $paths->migrations()))->migrate();

echo $applied === [] ? "Nothing to migrate.\n" : 'Applied: ' . implode(', ', $applied) . "\n";
