<?php

declare(strict_types=1);

namespace Sodeli\Http\Action;

use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Sodeli\Account\Devices;
use Sodeli\Account\Passwords;
use Sodeli\Account\Setup;
use Sodeli\Account\Throttle;
use Sodeli\Account\Users;
use Sodeli\Http\ClientAddress;
use Sodeli\Http\ClientError;
use Sodeli\Http\Input;
use Sodeli\Http\Json;

/**
 * POST /api/setup {code, email, name, password, deviceName}: makes the admin and logs this device in, answering
 * {token, user}. Only while the server has no users, and only with config.php's setup code, which an address may
 * get wrong only a few times in a row.
 */
final readonly class SetupAction
{
    public const int MAX_FAILURES_PER_ADDRESS = 10;

    public function __construct(
        private Setup $setup,
        private Users $users,
        private Devices $devices,
        private Throttle $throttle,
    ) {}

    public function __invoke(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        if (!$this->setup->isNeeded()) {
            throw new ClientError($request, 409, 'setup-done');
        }
        if (!$this->setup->isConfigured()) {
            throw new ClientError($request, 403, 'setup-not-configured');
        }
        $input = Input::of($request);
        $byAddress = 'setup-address:' . ClientAddress::of($request);
        if ($this->throttle->isBlocked($byAddress, self::MAX_FAILURES_PER_ADDRESS)) {
            throw new ClientError($request, 429, 'too-many-attempts');
        }
        if (!$this->setup->checkCode($input->string('code', 200))) {
            $this->throttle->fail($byAddress);

            throw new ClientError($request, 403, 'wrong-setup-code', 'code');
        }
        $email = $input->email('email');
        $name = $input->string('name', 100);
        $password = $input->password('password', Passwords::MIN_LENGTH);
        $deviceName = $input->string('deviceName', 100);

        $userId = $this->setup->createAdmin($email, $name, $password);
        if ($userId === null) {
            throw new ClientError($request, 409, 'setup-done');
        }
        $device = $this->devices->create($userId, $deviceName);

        return Json::respond($response, ['token' => $device['token'], 'user' => $this->users->find($userId)?->toJson()], 201);
    }
}
