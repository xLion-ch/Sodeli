<?php

declare(strict_types=1);

namespace Sodeli\Sync;

use Sodeli\VersionsConfig;

/**
 * Which of a page's versions go: every version younger than `allDays` stays, then the last one of each day (UTC) until
 * `dailyDays`, then the last one of each month. The newest version always stays.
 */
final class Retention
{
    private const int DAY = 86_400_000;

    /**
     * @param list<array{id: string, madeAt: int}> $versions one page's versions
     * @param int $now milliseconds
     *
     * @return list<string> the ids of the versions to delete
     */
    public static function prune(array $versions, int $now, VersionsConfig $config): array
    {
        usort($versions, static fn(array $a, array $b): int => [$a['madeAt'], $a['id']] <=> [$b['madeAt'], $b['id']]);
        // The last version seen per day or month bucket wins: later ones replace earlier ones.
        $last = [];
        $delete = [];
        foreach ($versions as $version) {
            $age = $now - $version['madeAt'];
            if ($age < $config->allDays * self::DAY) {
                continue;
            }
            $seconds = intdiv($version['madeAt'], 1000);
            $bucket = $age < $config->dailyDays * self::DAY ? 'd' . gmdate('Y-m-d', $seconds) : 'm' . gmdate('Y-m', $seconds);
            if (isset($last[$bucket])) {
                $delete[] = $last[$bucket];
            }
            $last[$bucket] = $version['id'];
        }

        return $delete;
    }
}
