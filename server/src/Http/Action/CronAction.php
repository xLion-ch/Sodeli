<?php

declare(strict_types=1);

namespace Sodeli\Http\Action;

use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Sodeli\Account\Devices;
use Sodeli\Backup\NightlyBackup;
use Sodeli\Config;
use Sodeli\Http\ClientError;
use Sodeli\Http\Json;
use Sodeli\Http\TimeBudget;
use Sodeli\Paths;
use Sodeli\Push\ReminderSender;
use Sodeli\Update\UpdateCron;

/**
 * GET or POST /api/cron, for an outside cron every few minutes, also as /api/reminders/run, its name from before it
 * updated the server. It deletes devices that expired (Account\Devices), sends the tasks' reminders that are due,
 * then, in the time left, does what the update setting says (Update\UpdateCron), then works on the nightly backup
 * (Backup\NightlyBackup), and notes when it ran, for the admin's settings. It answers {reminders, sent, failed,
 * emailed, update, backup}: backup is "done", "under-way", "none", "busy" (another call is at it) or "failed" (in PHP's
 * error log).
 *
 * It takes config.php's cron_token as "Authorization: Bearer <token>" alone, never in the address, which ends up in
 * logs and in cron services' lists. 404 while config.php sets none, 401 "invalid-token" for another or for none. A call
 * with the right token as ?token=<token>, as servers took it before, is refused too, and noted, for the admin's
 * settings to say why the cron does nothing (Update\ServerStatus).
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
        private Devices $devices,
        private NightlyBackup $backup,
    ) {}

    public function __invoke(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        $deadline = TimeBudget::deadline(self::SECONDS);
        $expected = $this->config->cronToken;
        if ($expected === null) {
            throw new ClientError($request, 404, 'not-found');
        }
        $header = $request->getHeaderLine('Authorization');
        if (!str_starts_with($header, 'Bearer ') || !hash_equals($expected, substr($header, 7))) {
            $inAddress = $request->getQueryParams()['token'] ?? null;
            if (is_string($inAddress) && hash_equals($expected, $inAddress)) {
                @file_put_contents($this->paths->cronTokenInAddress(), (string) time());
            }

            throw new ClientError($request, 401, 'invalid-token');
        }
        @file_put_contents($this->paths->cronLastRun(), (string) time());
        // Forgotten devices go, so that their reminders do too.
        $this->devices->deleteExpired();
        $uri = $request->getUri();
        $origin = "{$uri->getScheme()}://{$uri->getAuthority()}";
        $result = $this->sender->run((int) floor(microtime(true) * 1000), $origin);

        $update = $this->updates->run($deadline, $origin);

        return Json::respond($response, $result + ['update' => $update, 'backup' => $this->backUp($deadline)]);
    }

    /** Works on the nightly backup, unless an update is migrating the database. */
    private function backUp(int $deadline): string
    {
        if (is_file($this->paths->maintenance())) {
            return 'none';
        }
        try {
            return $this->backup->run($deadline);
        } catch (\Throwable $error) {
            error_log('Sodeli: the nightly backup failed: ' . $error->getMessage());

            return 'failed';
        }
    }
}
