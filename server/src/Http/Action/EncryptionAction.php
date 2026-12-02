<?php

declare(strict_types=1);

namespace Sodeli\Http\Action;

use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Sodeli\Account\Encryption;
use Sodeli\Http\ClientError;
use Sodeli\Http\Input;
use Sodeli\Http\Json;
use Sodeli\Http\Middleware\AuthenticateMiddleware;

/**
 * The account's encryption (Account\Encryption), which its devices do: the server keeps its state, the
 * salt and the check, never the key. Each answers {state, salt, check}.
 *
 * GET /api/encryption: as it is.
 * POST /api/encryption/start {salt, check}: from off to enabling, marking the account's own spaces as encrypted.
 * POST /api/encryption/disable: from on (or enabling) to disabling.
 * POST /api/encryption/finish: enabling to on, or disabling to off once no space is encrypted any more.
 * POST /api/encryption/reset {salt, check}: a lost key; deletes what's encrypted on the server, then enabling.
 *
 * 409 "state" when the account isn't in the state the step starts from, or, finishing, has spaces still encrypted.
 */
final readonly class EncryptionAction
{
    public function __construct(private Encryption $encryption) {}

    /** @param array{action?: string} $args */
    public function __invoke(ServerRequestInterface $request, ResponseInterface $response, array $args): ResponseInterface
    {
        $userId = AuthenticateMiddleware::user($request)->id;
        $action = $args['action'] ?? null;
        if ($action === null) {
            return Json::respond($response, $this->encryption->of($userId));
        }
        $done = match ($action) {
            'start', 'reset' => $this->keyed($request, $userId, $action),
            'disable' => $this->encryption->disable($userId),
            default => $this->encryption->finish($userId) !== null,
        };
        if (!$done) {
            throw new ClientError($request, 409, 'state');
        }

        return Json::respond($response, $this->encryption->of($userId));
    }

    private function keyed(ServerRequestInterface $request, int $userId, string $action): bool
    {
        $input = Input::of($request);
        $salt = $input->string('salt', 64);
        $check = $input->string('check', 255);
        if (preg_match(Encryption::SALT, $salt) !== 1) {
            throw new ClientError($request, 422, 'invalid', 'salt');
        }
        if (preg_match(Encryption::CHECK, $check) !== 1) {
            throw new ClientError($request, 422, 'invalid', 'check');
        }

        return $action === 'start' ? $this->encryption->start($userId, $salt, $check) : $this->encryption->reset($userId, $salt, $check);
    }
}
