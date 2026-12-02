<?php

declare(strict_types=1);

namespace Sodeli\Http\Action;

use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Sodeli\Account\CalendarPasswords;
use Sodeli\Http\ClientError;
use Sodeli\Http\ConfirmPassword;
use Sodeli\Http\Input;
use Sodeli\Http\Json;
use Sodeli\Http\Middleware\AuthenticateMiddleware;

/**
 * The account's calendar passwords, for CalDAV alone, at /api/calendar-passwords:
 *
 * - GET: {passwords: [{id, name, createdAt, lastSeenAt}]}, the newest first
 * - POST {name, password}: makes one, the account's own password confirming it, and answers {id, name, password}
 *   with the new password, shown this once; 403 "wrong-password"
 * - DELETE /{id}: revokes one, which logs its calendar app out; 404 for one that isn't the account's
 */
final readonly class CalendarPasswordsAction
{
    public function __construct(
        private CalendarPasswords $passwords,
        private ConfirmPassword $confirmPassword,
    ) {}

    /** @param array{id?: string} $args */
    public function __invoke(ServerRequestInterface $request, ResponseInterface $response, array $args): ResponseInterface
    {
        $user = AuthenticateMiddleware::user($request);
        if (isset($args['id'])) {
            if (!$this->passwords->deleteForUser($user->id, (int) $args['id'])) {
                throw new ClientError($request, 404, 'not-found');
            }

            return $response->withStatus(204);
        }
        if ($request->getMethod() === 'GET') {
            return Json::respond($response, ['passwords' => $this->passwords->listForUser($user->id)]);
        }
        $input = Input::of($request);
        $name = $input->string('name', 100);
        $this->confirmPassword->check($request, $user->id, $input);
        $created = $this->passwords->create($user->id, $name);

        return Json::respond($response, ['id' => $created['id'], 'name' => $name, 'password' => $created['password']], 201);
    }
}
