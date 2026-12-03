<?php

declare(strict_types=1);

namespace Sodeli\Http\Action;

use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Sodeli\Account\Devices;
use Sodeli\Account\HandoffCodes;
use Sodeli\Account\Limit;
use Sodeli\Account\LoginTickets;
use Sodeli\Account\PasskeyFailed;
use Sodeli\Account\Passkeys;
use Sodeli\Account\Throttle;
use Sodeli\Account\Users;
use Sodeli\Http\ClientAddress;
use Sodeli\Http\ClientError;
use Sodeli\Http\Input;
use Sodeli\Http\Json;
use Sodeli\Http\PasskeyInput;

/**
 * Logging in with a passkey, at /api/auth/passkey:
 *
 * - POST /options {ticket?}: {challenge, options} for navigator.credentials.get(). Without a ticket, for any passkey,
 *   which logs in on its own. With the ticket of a password, for that user's, as the login's second step.
 * - POST {challenge, credential, deviceName, ticket?}: logs the device in, {token, user}; else 401 "passkey-failed".
 * - POST {challenge, credential, handoff}: logs no device in, but answers {code} for the desktop app, bound to the
 *   app's challenge in "handoff" (HandoffCodes).
 */
final readonly class PasskeyLoginAction
{
    public const int MAX_FAILURES_PER_ADDRESS = 20;

    public function __construct(
        private Passkeys $passkeys,
        private LoginTickets $tickets,
        private Users $users,
        private Devices $devices,
        private Throttle $throttle,
        private HandoffCodes $handoffCodes,
    ) {}

    /** @param array{step?: string} $args */
    public function __invoke(ServerRequestInterface $request, ResponseInterface $response, array $args): ResponseInterface
    {
        $input = Input::of($request);
        $rpId = $request->getUri()->getHost();
        $ticket = null;
        $ticketToken = $input->optionalString('ticket', 100);
        if ($ticketToken !== null) {
            $ticket = $this->tickets->find($ticketToken) ?? throw new ClientError($request, 401, 'ticket-invalid');
        }

        if (($args['step'] ?? null) === 'options') {
            return Json::respond($response, $this->passkeys->requestOptions($rpId, $ticket['userId'] ?? null));
        }

        $byAddress = 'passkey-address:' . ClientAddress::of($request);
        $attempt = $this->throttle->attempt([new Limit($byAddress, self::MAX_FAILURES_PER_ADDRESS)])
            ?? throw new ClientError($request, 429, 'too-many-attempts');
        $challenge = $input->string('challenge', 100);
        $handoff = $input->optionalString('handoff', 100);
        if ($handoff !== null && ($ticket !== null || !HandoffCodes::isChallenge($handoff))) {
            throw new ClientError($request, 422, 'invalid', 'handoff');
        }
        $deviceName = $handoff === null ? $input->string('deviceName', 100) : '';
        $credential = PasskeyInput::asserted($input);
        try {
            $userId = $this->passkeys->authenticate($challenge, $rpId, $credential);
        } catch (PasskeyFailed) {
            throw new ClientError($request, 401, 'passkey-failed');
        }
        $attempt->succeeded();
        if ($ticket !== null) {
            if ($ticket['userId'] !== $userId) {
                throw new ClientError($request, 401, 'passkey-failed');
            }
            $this->tickets->delete($ticket['id']);
        }

        $user = $this->users->find($userId) ?? throw new ClientError($request, 401, 'passkey-failed');
        if ($handoff !== null) {
            return Json::respond($response, ['code' => $this->handoffCodes->create($user->id, $handoff)]);
        }
        $device = $this->devices->create($user->id, $deviceName);

        return Json::respond($response, ['token' => $device['token'], 'user' => $user->toJson()]);
    }
}
