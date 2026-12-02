<?php

declare(strict_types=1);

// Builds the server package of a release (Sodeli\Update\Package): sodeli-server-<version>.zip and its manifest,
// sodeli-server.json, from this server/ with its production vendor/ and the app's build. CI runs it; so can you:
//
//   composer install --no-dev && php bin/package.php <version> ../app/dist ../release [<release notes URL>]

use Sodeli\Update\Package;

require dirname(__DIR__) . '/vendor/autoload.php';

$arguments = is_array($_SERVER['argv'] ?? null) ? $_SERVER['argv'] : [];
[, $version, $ui, $out] = $arguments + [null, null, null, null];
if (!is_string($version) || !is_string($ui) || !is_string($out)) {
    fwrite(STDERR, "Usage: php bin/package.php <version> <app's dist/> <output folder> [<release notes URL>]\n");
    exit(2);
}
$built = Package::build(dirname(__DIR__), $ui, $version, $out, is_string($arguments[4] ?? null) ? $arguments[4] : '');
echo "{$built['zip']}\n{$built['manifest']}\n";
