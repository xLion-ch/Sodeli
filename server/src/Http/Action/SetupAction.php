<?php

declare(strict_types=1);

namespace Sodeli\Http\Action;

use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Sodeli\Account\Devices;
use Sodeli\Account\Passwords;
use Sodeli\Account\Setup;
use Sodeli\Account\Users;
use Sodeli\Http\ClientError;
use Sodeli\Http\Input;
use Sodeli\Http\InstallGate;
use Sodeli\Http\Json;

/**
 * POST /api/setup {code, email, name, password, deviceName}: makes the admin and logs this device in, answering
 * {token, user}. Only while the server has no users, and only with the install code (InstallGate), which goes once
 * the admin exists. Migrates the database first.
 */
final readonly class SetupAction
{
    public function __construct(
        private Setup $setup,
        private Users $users,
        private Devices $devices,
        private InstallGate $gate,
    ) {}

    public function __invoke(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        if (!$this->setup->isNeeded()) {
            throw new ClientError($request, 409, 'setup-done');
        }
        $input = Input::of($request);
        $this->gate->require($request, $input);
        $this->setup->migrate();
        $email = $input->email('email');
        $name = $input->string('name', 100);
        $password = $input->password('password', Passwords::MIN_LENGTH);
        $deviceName = $input->string('deviceName', 100);

        $userId = $this->setup->createAdmin($email, $name, $password);
        if ($userId === null) {
            throw new ClientError($request, 409, 'setup-done');
        }
        $device = $this->devices->create($userId, $deviceName);
        $this->setup->finish();

        return Json::respond($response, ['token' => $device['token'], 'user' => $this->users->find($userId)?->toJson()], 201);
    }
}
