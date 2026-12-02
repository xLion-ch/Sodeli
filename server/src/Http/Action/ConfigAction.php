<?php

declare(strict_types=1);

namespace Sodeli\Http\Action;

use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Sodeli\Config;
use Sodeli\Http\Json;
use Sodeli\Http\Middleware\AuthenticateMiddleware;
use Sodeli\Paths;
use Sodeli\Push\Base64Url;
use Sodeli\Push\VapidKeys;
use Sodeli\Sync\Files;
use Sodeli\Update\Updater;

/**
 * GET /api/config: what config.php tells the app, which keeps it on the device: {files: {blocks, maxFileBytes, room}},
 * the file blocks the editor offers, the largest file it may upload, and how many bytes the user may still upload,
 * by the account's total and the server's. Null for no limit. And {reminders: {publicKey}}, the key browsers subscribe to
 * reminders with, or null while config.php sets no cron_token; {mail}, whether the server sends emails; and, for an
 * admin, {update}: the version of a newer release the last check found, or null.
 */
final readonly class ConfigAction
{
    public function __construct(
        private Config $config,
        private Files $files,
        private Paths $paths,
        private Updater $updater,
    ) {}

    public function __invoke(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        $limits = $this->config->files;
        $user = AuthenticateMiddleware::user($request);
        $rooms = [];
        if ($limits->maxAccountBytes !== null) {
            $rooms[] = $limits->maxAccountBytes - $this->files->accountBytes($user->id);
        }
        if ($limits->maxServerBytes !== null) {
            $rooms[] = $limits->maxServerBytes - $this->files->serverBytes();
        }

        return Json::respond($response, [
            'files' => [
                'blocks' => $limits->blocks,
                'maxFileBytes' => $limits->maxFileBytes,
                'room' => $rooms === [] ? null : max(0, min($rooms)),
            ],
            'reminders' => $this->config->cronToken === null
                ? null
                : ['publicKey' => Base64Url::encode(VapidKeys::load($this->paths)->publicKey)],
            'mail' => $this->config->mail !== null,
            'update' => $user->isAdmin ? $this->updater->available()?->version : null,
        ]);
    }
}
