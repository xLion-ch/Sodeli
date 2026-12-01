<?php

declare(strict_types=1);

namespace Sodeli\Http\Action;

use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Sodeli\Account\PasskeyFailed;
use Sodeli\Account\Passkeys;
use Sodeli\Http\ClientError;
use Sodeli\Http\ConfirmPassword;
use Sodeli\Http\Input;
use Sodeli\Http\Json;
use Sodeli\Http\Middleware\AuthenticateMiddleware;
use Sodeli\Http\PasskeyInput;

/**
 * The user's passkeys, at /api/passkeys:
 *
 * - GET: {passkeys: [{id, name, createdAt, lastUsedAt}]}
 * - POST /options {password}: {challenge, options} for navigator.credentials.create()
 * - POST {challenge, name, credential}: keeps the new passkey; 400 "passkey-failed"
 * - DELETE /{id}: removes one
 */
final readonly class PasskeysAction
{
    public function __construct(
        private Passkeys $passkeys,
        private ConfirmPassword $confirmPassword,
    ) {}

    /** @param array{step?: string, id?: string} $args */
    public function __invoke(ServerRequestInterface $request, ResponseInterface $response, array $args): ResponseInterface
    {
        $user = AuthenticateMiddleware::user($request);
        $rpId = $request->getUri()->getHost();

        if (isset($args['id'])) {
            if (!$this->passkeys->deleteForUser($user->id, (int) $args['id'])) {
                throw new ClientError($request, 404, 'not-found');
            }

            return $response->withStatus(204);
        }
        if ($request->getMethod() === 'GET') {
            return Json::respond($response, ['passkeys' => $this->passkeys->listForUser($user->id)]);
        }

        $input = Input::of($request);
        if (($args['step'] ?? null) === 'options') {
            $this->confirmPassword->check($request, $user->id, $input);

            return Json::respond($response, $this->passkeys->creationOptions($user, $rpId));
        }

        $challenge = $input->string('challenge', 100);
        $name = $input->string('name', 100);
        $credential = PasskeyInput::created($input);
        try {
            $id = $this->passkeys->register($user->id, $challenge, $rpId, $credential, $name);
        } catch (PasskeyFailed) {
            throw new ClientError($request, 400, 'passkey-failed');
        }

        return Json::respond($response, ['id' => $id], 201);
    }
}
