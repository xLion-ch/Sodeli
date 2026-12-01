<?php

declare(strict_types=1);

namespace Sodeli\Http\Action;

use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Sodeli\Account\Totp;
use Sodeli\Account\TwoFactor;
use Sodeli\Http\ClientError;
use Sodeli\Http\ConfirmPassword;
use Sodeli\Http\Input;
use Sodeli\Http\Json;
use Sodeli\Http\Middleware\AuthenticateMiddleware;

/**
 * The user's two-factor login, at /api/auth/two-factor:
 *
 * - GET: {enabled, recoveryCodesLeft}
 * - POST /setup {password}: a new pending secret, {secret, uri}, for the authenticator app
 * - POST /enable {code}: turns it on with a code from the app, answering {recoveryCodes}; 422 "wrong-code"
 * - POST /disable {password}: turns it off
 * - POST /recovery-codes {password}: ten new recovery codes, {recoveryCodes}, replacing the old ones
 */
final readonly class TwoFactorAction
{
    public function __construct(
        private TwoFactor $twoFactor,
        private ConfirmPassword $confirmPassword,
    ) {}

    /** @param array{step?: string} $args */
    public function __invoke(ServerRequestInterface $request, ResponseInterface $response, array $args): ResponseInterface
    {
        $user = AuthenticateMiddleware::user($request);
        $step = $args['step'] ?? null;
        if ($step === null) {
            return Json::respond($response, [
                'enabled' => $this->twoFactor->isEnabled($user->id),
                'recoveryCodesLeft' => $this->twoFactor->recoveryCodesLeft($user->id),
            ]);
        }

        $input = Input::of($request);
        $enabled = $this->twoFactor->isEnabled($user->id);
        switch ($step) {
            case 'setup':
                if ($enabled) {
                    throw new ClientError($request, 409, 'two-factor-enabled');
                }
                $this->confirmPassword->check($request, $user->id, $input);
                $secret = $this->twoFactor->begin($user->id);

                return Json::respond($response, ['secret' => $secret, 'uri' => Totp::uri($secret, $user->email)]);

            case 'enable':
                if ($enabled) {
                    throw new ClientError($request, 409, 'two-factor-enabled');
                }
                $codes = $this->twoFactor->enable($user->id, $input->string('code', 20));
                if ($codes === null) {
                    throw new ClientError($request, 422, 'wrong-code', 'code');
                }

                return Json::respond($response, ['recoveryCodes' => $codes]);

            case 'disable':
                $this->confirmPassword->check($request, $user->id, $input);
                $this->twoFactor->disable($user->id);

                return $response->withStatus(204);

            case 'recovery-codes':
                if (!$enabled) {
                    throw new ClientError($request, 409, 'two-factor-disabled');
                }
                $this->confirmPassword->check($request, $user->id, $input);

                return Json::respond($response, ['recoveryCodes' => $this->twoFactor->createRecoveryCodes($user->id)]);
        }

        throw new ClientError($request, 404, 'not-found');
    }
}
