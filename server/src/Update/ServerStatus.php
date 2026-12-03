<?php

declare(strict_types=1);

namespace Sodeli\Update;

use Psr\Http\Message\ServerRequestInterface;
use Sodeli\Config;
use Sodeli\Install\Requirements;
use Sodeli\Paths;

/** What the admin's settings show of the server (GET /api/admin/server): its version, its updates, its cron. */
final readonly class ServerStatus
{
    public function __construct(
        private Updater $updater,
        private UpdateSettings $settings,
        private UpdateLog $log,
        private Requirements $requirements,
        private Paths $paths,
        private Config $config,
    ) {}

    /** @return array<string, mixed> */
    public function of(ServerRequestInterface $request): array
    {
        $available = $this->updater->available();
        $state = $this->updater->state();
        $lastCheck = $this->updater->lastCheck();
        $cron = is_file($this->paths->cronLastRun()) ? (int) file_get_contents($this->paths->cronLastRun()) : null;
        $inAddress = is_file($this->paths->cronTokenInAddress()) ? (int) file_get_contents($this->paths->cronTokenInAddress()) : null;
        $step = $state === null ? null : ['step' => $state['step'], 'version' => $state['version'], 'error' => $state['error'] ?? null];
        $iso = static fn(?int $at): ?string => $at === null || $at <= 0 ? null : gmdate('Y-m-d\TH:i:s\Z', $at);

        return [
            'version' => $this->updater->running(),
            'obstacle' => $this->updater->obstacle(),
            'policy' => $this->settings->policy(),
            'available' => $available === null ? null : [
                'version' => $available->version,
                'notes' => $available->notes,
                'sameMajor' => $this->updater->isSameMajor($available->version),
                'problems' => $available->problems(),
            ],
            'lastCheck' => ['at' => $iso($lastCheck['at']), 'error' => $lastCheck['error']],
            'state' => $step,
            'previous' => $this->updater->previous(),
            'uploaded' => $this->updater->uploadedFolder(),
            // tokenInAddressAt: the last call refused for its token in the address, unless the cron called rightly since.
            'cron' => [
                'configured' => $this->config->cronToken !== null,
                'lastRunAt' => $iso($cron),
                'tokenInAddressAt' => $inAddress !== null && $inAddress > ($cron ?? 0) ? $iso($inAddress) : null,
            ],
            'log' => $this->log->recent(),
            'requirements' => $this->requirements->check($request, false),
        ];
    }
}
