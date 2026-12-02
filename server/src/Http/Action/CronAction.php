<?php

declare(strict_types=1);

namespace Sodeli\Http\Action;

use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Sodeli\Config;
use Sodeli\Http\ClientError;
use Sodeli\Http\Json;
use Sodeli\Http\TimeBudget;
use Sodeli\Paths;
use Sodeli\Push\ReminderSender;
use Sodeli\Update\UpdateCron;

/**
 * GET or POST /api/cron, for an outside cron every few minutes, also as /api/reminders/run, its name from before it
 * updated the server. It sends the tasks' reminders that are due, then, in the time left, does what the update setting
 * says (Update\UpdateCron), and notes when it ran, for the admin's settings. It answers {reminders, sent, failed,
 * emailed, update}.
 *
 * It takes config.php's cron_token as "Authorization: Bearer <token>" or as ?token=<token>, since some cron services
 * only call a URL. 404 while config.php sets none, 401 "invalid-token" for another.
 */
final readonly class CronAction
{
    /** How long a call may work, at most: cron services wait 30 seconds or so. */
    public const int SECONDS = 25;

    public function __construct(
        private Config $config,
        private Paths $paths,
        private ReminderSender $sender,
        private UpdateCron $updates,
    ) {}

    public function __invoke(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        $deadline = TimeBudget::deadline(self::SECONDS);
        $expected = $this->config->cronToken;
        if ($expected === null) {
            throw new ClientError($request, 404, 'not-found');
        }
        $header = $request->getHeaderLine('Authorization');
        $token = str_starts_with($header, 'Bearer ') ? substr($header, 7) : ($request->getQueryParams()['token'] ?? '');
        if (!is_string($token) || !hash_equals($expected, $token)) {
            throw new ClientError($request, 401, 'invalid-token');
        }
        @file_put_contents($this->paths->cronLastRun(), (string) time());
        $uri = $request->getUri();
        $origin = "{$uri->getScheme()}://{$uri->getAuthority()}";
        $result = $this->sender->run((int) floor(microtime(true) * 1000), $origin);

        return Json::respond($response, $result + ['update' => $this->updates->run($deadline, $origin)]);
    }
}
