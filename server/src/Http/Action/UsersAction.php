<?php

declare(strict_types=1);

namespace Sodeli\Http\Action;

use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Sodeli\Account\Users;
use Sodeli\Http\Json;

/** GET /api/users: the server's accounts, {users: [{id, name, email}]}, by name, for sharing a space with them. */
final readonly class UsersAction
{
    public function __construct(private Users $users) {}

    public function __invoke(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        return Json::respond($response, ['users' => $this->users->listAll()]);
    }
}
