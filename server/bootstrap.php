<?php

declare(strict_types=1);

// One version of the server's code: what public/index.php, the loader, runs. It answers a function that handles the
// request, for the root of the installation and this version's folder: the app as config.php sets it up, or, without
// config.php, the installer (Kernel::createInstaller). Anything that fails before it handles the request, the loader
// sees, and may go back to the previous version for.

use Slim\Psr7\Factory\ServerRequestFactory;
use Sodeli\Config;
use Sodeli\Http\AfterResponse;
use Sodeli\Kernel;
use Sodeli\Paths;

require __DIR__ . '/vendor/autoload.php';

return static function (string $root): \Closure {
    $paths = new Paths($root, __DIR__);
    $app = is_file($paths->config())
        ? Kernel::create(Config::fromFile($paths->config()), $paths)
        : Kernel::createInstaller($paths);

    return static function () use ($app): void {
        $app->run(ServerRequestFactory::createFromGlobals());
        // What waits until after the answer, such as an email whose time would tell something (AfterResponse).
        $after = $app->getContainer()->get(AfterResponse::class);
        if ($after instanceof AfterResponse) {
            $after->run();
        }
    };
};
