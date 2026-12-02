<?php

declare(strict_types=1);

namespace Sodeli\Update;

use Sodeli\Account\AccountSettings;
use Sodeli\Account\Users;
use Sodeli\Mail\Emails;
use Sodeli\Mail\Mailer;

/**
 * What the cron (/api/cron) does for updates, in the time its call has left, as UpdateSettings says:
 *
 * - an update under way, whoever started it, goes on;
 * - unless the setting is "off", every Updater::CHECK_EVERY_SECONDS it checks for a release; a new one is emailed to the
 *   admins once, unless it's installed right away;
 * - with "automatic", a release of the same major version is installed. A new major version waits for a click.
 */
final readonly class UpdateCron
{
    public function __construct(
        private Updater $updater,
        private UpdateSettings $settings,
        private Users $users,
        private AccountSettings $accounts,
        private Mailer $mailer,
    ) {}

    /**
     * @param string $origin the server's address, for the emails' links
     *
     * @return string what it did: "none", "checked", "updating", "updated", "failed"
     */
    public function run(int $deadline, string $origin): string
    {
        if ($this->updater->isUnderWay()) {
            return $this->carryOn($deadline);
        }
        $policy = $this->settings->policy();
        if ($policy === 'off' || $this->updater->obstacle() === 'dev') {
            return 'none';
        }
        $manifest = $this->updater->available();
        if ($this->updater->isCheckDue()) {
            try {
                $manifest = $this->updater->check();
            } catch (UpdateError) {
                return 'failed';
            }
        }
        if ($manifest === null) {
            return 'checked';
        }
        if ($policy === 'automatic' && $this->updater->isSameMajor($manifest->version) && $this->updater->obstacle() === null
            && $manifest->problems() === [] && ($this->updater->state()['version'] ?? null) !== $manifest->version) {
            try {
                $this->updater->start();
            } catch (UpdateError) {
                return 'failed';
            }

            return $this->carryOn($deadline);
        }
        if ($this->updater->markNotified()) {
            $this->notify($manifest, $origin);
        }

        return 'checked';
    }

    private function carryOn(int $deadline): string
    {
        $this->updater->step($deadline);
        $state = $this->updater->state();

        return match (true) {
            $state === null => 'updated',
            $state['step'] === 'failed' => 'failed',
            default => 'updating',
        };
    }

    private function notify(Manifest $manifest, string $origin): void
    {
        if (!$this->mailer->enabled()) {
            return;
        }
        foreach ($this->users->admins() as $admin) {
            $this->mailer->send(Emails::updateAvailable(
                $this->accounts->language($admin['id']) ?? 'en',
                $admin['email'],
                $admin['name'],
                $manifest->version,
                $this->updater->running(),
                (string) parse_url($origin, PHP_URL_HOST),
                $manifest->notes,
                "{$origin}/settings#server",
            ));
        }
    }
}
