<?php

declare(strict_types=1);

namespace Sodeli\Http\Action\Install;

use Psr\Container\ContainerInterface;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Sodeli\Account\Setup;
use Sodeli\Http\ClientError;
use Sodeli\Http\Input;
use Sodeli\Http\InstallGate;
use Sodeli\Kernel;

/**
 * POST /api/setup/code {code}: whether the install code is right, before the installer asks for more. 204, or as
 * InstallGate refuses. With config.php, only while the server has no admin: 409 "setup-done" after.
 */
final readonly class InstallCodeAction
{
    public function __construct(
        private InstallGate $gate,
        private ContainerInterface $container,
    ) {}

    public function __invoke(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        // The installer's container says it's the installer's: then there's no database to ask.
        if (!$this->container->has(Kernel::INSTALL_MODE)) {
            $setup = $this->container->get(Setup::class);
            assert($setup instanceof Setup);
            if (!$setup->isNeeded()) {
                throw new ClientError($request, 409, 'setup-done');
            }
        }
        $this->gate->require($request, Input::of($request));

        return $response->withStatus(204);
    }
}
