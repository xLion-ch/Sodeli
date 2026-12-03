<?php

declare(strict_types=1);

namespace Sodeli\Http\Action;

use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Sodeli\Account\Devices;
use Sodeli\Account\HandoffCodes;
use Sodeli\Account\Limit;
use Sodeli\Account\Throttle;
use Sodeli\Account\Users;
use Sodeli\Http\ClientAddress;
use Sodeli\Http\ClientError;
use Sodeli\Http\Input;
use Sodeli\Http\Json;

/**
 * POST /api/auth/handoff {code, verifier, deviceName}: the desktop app swaps a code from a login in the browser,
 * with the verifier whose SHA-256 the code is bound to, for its device token: {token, user}. Else 401
 * "handoff-invalid".
 */
final readonly class HandoffAction
{
    public const int MAX_FAILURES_PER_ADDRESS = 20;

    public function __construct(
        private HandoffCodes $codes,
        private Users $users,
        private Devices $devices,
        private Throttle $throttle,
    ) {}

    public function __invoke(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        $input = Input::of($request);
        $code = $input->string('code', 100);
        $verifier = $input->string('verifier', 100);
        $deviceName = $input->string('deviceName', 100);

        $byAddress = 'handoff-address:' . ClientAddress::of($request);
        $attempt = $this->throttle->attempt([new Limit($byAddress, self::MAX_FAILURES_PER_ADDRESS)])
            ?? throw new ClientError($request, 429, 'too-many-attempts');
        $userId = $this->codes->redeem($code, $verifier);
        $user = $userId === null ? null : $this->users->find($userId);
        if ($user === null) {
            throw new ClientError($request, 401, 'handoff-invalid');
        }
        $attempt->succeeded();
        $device = $this->devices->create($user->id, $deviceName);

        return Json::respond($response, ['token' => $device['token'], 'user' => $user->toJson()]);
    }
}
