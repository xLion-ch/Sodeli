<?php

declare(strict_types=1);

namespace Sodeli\Update;

use Sodeli\Paths;

/**
 * Whether the server updates itself, in var/update/settings.json, since the admin changes it in the app, and the
 * installer sets it first:
 *
 * - "off": nothing happens by itself; the admin's settings check when they're opened.
 * - "notify": the cron checks, and the admins get one email per new version and see it in the app.
 * - "automatic": the cron also installs new releases of the same major version; a new major version only notifies.
 *
 * Without the file, as on a server moved over from before the installer: "notify".
 */
final readonly class UpdateSettings
{
    public const array POLICIES = ['off', 'notify', 'automatic'];

    public function __construct(private Paths $paths) {}

    /** @return 'off'|'notify'|'automatic' */
    public function policy(): string
    {
        $data = is_file($this->file()) ? json_decode((string) file_get_contents($this->file()), true) : null;
        $policy = is_array($data) ? ($data['policy'] ?? null) : null;

        return match ($policy) {
            'off', 'notify', 'automatic' => $policy,
            default => 'notify',
        };
    }

    public function setPolicy(string $policy): void
    {
        if (!in_array($policy, self::POLICIES, true)) {
            throw new \InvalidArgumentException("Not a policy: {$policy}");
        }
        $file = $this->file();
        if (!is_dir(dirname($file)) && !@mkdir(dirname($file), 0o770, true) && !is_dir(dirname($file))) {
            throw new \RuntimeException("Can't make " . dirname($file));
        }
        $temporary = $file . '.' . bin2hex(random_bytes(4));
        file_put_contents($temporary, json_encode(['policy' => $policy]) . "\n");
        rename($temporary, $file);
    }

    private function file(): string
    {
        return $this->paths->updates() . '/settings.json';
    }
}
