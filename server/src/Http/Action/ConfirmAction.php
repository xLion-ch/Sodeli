<?php

declare(strict_types=1);

namespace Sodeli\Http\Action;

use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Sodeli\Account\PasskeyFailed;
use Sodeli\Account\Passkeys;
use Sodeli\Http\ClientError;
use Sodeli\Http\ConfirmPassword;
use Sodeli\Http\FreshConfirmation;
use Sodeli\Http\Input;
use Sodeli\Http\Json;
use Sodeli\Http\Middleware\AuthenticateMiddleware;
use Sodeli\Http\PasskeyInput;

/**
 * Asks who's at a logged-in device again, before it shows what a device left open shouldn't show to anyone: the
 * encryption key. The device keeps the key; this only tells it whether to show it.
 *
 * POST /api/auth/confirm/options: {challenge, options} for navigator.credentials.get(), for the user's passkeys.
 * POST /api/auth/confirm {password} or {challenge, credential}: 204 when it's the user's password or one of their
 * passkeys; 403 "wrong-password" on "password", or 403 "passkey-failed" (not 401, which logs a device out). Wrong
 * passwords count, as at login. It also gives the device a fresh confirmation (FreshConfirmation), for the admin's
 * backup, reset links and removing accounts.
 */
final readonly class ConfirmAction
{
    public function __construct(
        private ConfirmPassword $password,
        private Passkeys $passkeys,
        private FreshConfirmation $confirmation,
    ) {}

    /** @param array{step?: string} $args */
    public function __invoke(ServerRequestInterface $request, ResponseInterface $response, array $args): ResponseInterface
    {
        $user = AuthenticateMiddleware::user($request);
        $rpId = $request->getUri()->getHost();
        if (($args['step'] ?? null) === 'options') {
            return Json::respond($response, $this->passkeys->requestOptions($rpId, $user->id));
        }
        $input = Input::of($request);
        if ($input->optionalString('challenge', 100) === null) {
            $this->password->check($request, $user->id, $input);
            $this->confirmation->grant(AuthenticateMiddleware::deviceId($request));

            return $response->withStatus(204);
        }
        try {
            if ($this->passkeys->authenticate($input->string('challenge', 100), $rpId, PasskeyInput::asserted($input)) !== $user->id) {
                throw new PasskeyFailed('another user');
            }
        } catch (PasskeyFailed) {
            throw new ClientError($request, 403, 'passkey-failed');
        }
        $this->confirmation->grant(AuthenticateMiddleware::deviceId($request));

        return $response->withStatus(204);
    }
}
