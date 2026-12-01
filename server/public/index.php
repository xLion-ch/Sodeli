<?php

declare(strict_types=1);

// The only entry point: the API at /api, and the bundled app at every other path.

use Slim\Psr7\Factory\ServerRequestFactory;
use Sodeli\Config;
use Sodeli\Kernel;
use Sodeli\Paths;

// PHP's built-in server (composer serve) serves the files in public/ itself.
if (PHP_SAPI === 'cli-server') {
    $uri = $_SERVER['REQUEST_URI'] ?? '/';
    $path = is_string($uri) ? parse_url($uri, PHP_URL_PATH) : null;
    if (is_string($path) && $path !== '/' && is_file(__DIR__ . $path)) {
        return false;
    }
}

$root = dirname(__DIR__);
require $root . '/vendor/autoload.php';

$paths = new Paths($root);
Kernel::create(Config::fromFile($paths->config()), $paths)
    ->run(ServerRequestFactory::createFromGlobals());
