<?php

declare(strict_types=1);

// Prints everything the end-to-end tests' database holds of pages: the records, the change log and the versions, as
// one text, for web/encryption.spec.ts to look for what must not be there in plaintext. SODELI_CONFIG names the
// tests' config.php, as for reset-database.php.

use Sodeli\Config;
use Sodeli\Database\ConnectionFactory;

require dirname(__DIR__, 3) . '/server/vendor/autoload.php';

$file = getenv('SODELI_CONFIG');
if (!is_string($file) || !str_contains($file, '/e2e/')) {
    fwrite(STDERR, "SODELI_CONFIG must name the end-to-end tests' config.php\n");
    exit(1);
}
$pdo = ConnectionFactory::create(Config::fromFile($file)->db);
foreach (['SELECT fields FROM records', 'SELECT fields FROM changes', 'SELECT snapshot FROM versions'] as $sql) {
    foreach ($pdo->query($sql)?->fetchAll(PDO::FETCH_COLUMN) ?: [] as $text) {
        echo $text, "\n";
    }
}
