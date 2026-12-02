<?php

declare(strict_types=1);

namespace Sodeli\Http\Action;

use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Sodeli\Http\ClientError;
use Sodeli\Http\Input;
use Sodeli\Http\Json;
use Sodeli\Http\TimeBudget;
use Sodeli\Update\ServerStatus;
use Sodeli\Update\UpdateError;
use Sodeli\Update\Updater;
use Sodeli\Update\UpdateSettings;

/**
 * The admin's updates, each answering the server's status as GET /api/admin/server does:
 *
 * - POST /api/admin/update/check: asks GitHub for the latest release now.
 * - POST /api/admin/update/start: starts installing it; POST /api/admin/update/folder {version}: starts switching to
 *   a version uploaded by FTP into versions/.
 * - POST /api/admin/update/step: carries the update on for a while; the app calls it until it's done.
 * - POST /api/admin/update/rollback: goes back to the previous version.
 * - PUT /api/admin/update/setting {policy}: "off", "notify" or "automatic" (Update\UpdateSettings).
 *
 * What can't be done: 409 with an Update\UpdateError's code, such as "busy", "nothing", "not-writable" or "php".
 * A failed check or step isn't an error: the status names it.
 */
final readonly class UpdateAction
{
    /** How long a step's request may work. */
    public const int SECONDS = 20;

    public function __construct(
        private Updater $updater,
        private UpdateSettings $settings,
        private ServerStatus $status,
    ) {}

    /** @param array{action: string} $args */
    public function __invoke(ServerRequestInterface $request, ResponseInterface $response, array $args): ResponseInterface
    {
        try {
            match ($args['action']) {
                'check' => $this->check(),
                'start' => $this->updater->start(),
                'folder' => $this->updater->startFolder(Input::of($request)->string('version', 20)),
                'step' => $this->updater->step(TimeBudget::deadline(self::SECONDS)),
                'rollback' => $this->updater->rollback(),
                'setting' => $this->setting($request),
                default => throw new ClientError($request, 404, 'not-found'),
            };
        } catch (UpdateError $error) {
            throw new ClientError($request, 409, $error->error);
        }

        return Json::respond($response, $this->status->of($request));
    }

    private function check(): void
    {
        try {
            $this->updater->check();
        } catch (UpdateError) {
            // In the status's lastCheck.
        }
    }

    private function setting(ServerRequestInterface $request): void
    {
        $policy = Input::of($request)->string('policy', 20);
        if (!in_array($policy, UpdateSettings::POLICIES, true)) {
            throw new ClientError($request, 422, 'invalid', 'policy');
        }
        $this->settings->setPolicy($policy);
    }
}
