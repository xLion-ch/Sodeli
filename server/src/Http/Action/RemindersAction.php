<?php

declare(strict_types=1);

namespace Sodeli\Http\Action;

use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Sodeli\Config;
use Sodeli\Http\ClientError;
use Sodeli\Http\Json;
use Sodeli\Push\ReminderSender;

/**
 * GET or POST /api/reminders/run, for an outside cron every few minutes: sends the tasks' reminders that are due, and
 * answers {reminders, sent, failed, emailed}. It takes config.php's reminders_token as "Authorization: Bearer <token>" or as
 * ?token=<token>, since some cron services only call a URL. 404 while config.php sets none, 401 "invalid-token"
 * for another.
 */
final readonly class RemindersAction
{
    public function __construct(
        private Config $config,
        private ReminderSender $sender,
    ) {}

    public function __invoke(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        $expected = $this->config->remindersToken;
        if ($expected === null) {
            throw new ClientError($request, 404, 'not-found');
        }
        $header = $request->getHeaderLine('Authorization');
        $token = str_starts_with($header, 'Bearer ') ? substr($header, 7) : ($request->getQueryParams()['token'] ?? '');
        if (!is_string($token) || !hash_equals($expected, $token)) {
            throw new ClientError($request, 401, 'invalid-token');
        }
        $uri = $request->getUri();

        return Json::respond($response, $this->sender->run((int) floor(microtime(true) * 1000), "{$uri->getScheme()}://{$uri->getAuthority()}"));
    }
}
