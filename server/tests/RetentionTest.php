<?php

declare(strict_types=1);

namespace Sodeli\Tests;

use PHPUnit\Framework\TestCase;
use Sodeli\Sync\Retention;
use Sodeli\VersionsConfig;

final class RetentionTest extends TestCase
{
    private const int DAY = 86_400_000;

    public function testKeepsEveryRecentVersionThenOnePerDayThenOnePerMonth(): void
    {
        $now = gmmktime(12, 0, 0, 6, 15, 2026) * 1000;
        $at = static fn(int $year, int $month, int $day, int $hour): int => gmmktime($hour, 0, 0, $month, $day, $year) * 1000;
        $versions = [
            // Within 30 days: all stay.
            ['id' => 'recent-1', 'madeAt' => $now - self::DAY],
            ['id' => 'recent-2', 'madeAt' => $now - self::DAY + 1000],
            // Older than 30 days, within a year: the last one of each day.
            ['id' => 'day-early', 'madeAt' => $at(2026, 3, 1, 8)],
            ['id' => 'day-late', 'madeAt' => $at(2026, 3, 1, 20)],
            ['id' => 'other-day', 'madeAt' => $at(2026, 3, 2, 9)],
            // Older than a year: the last one of each month.
            ['id' => 'month-early', 'madeAt' => $at(2025, 2, 3, 10)],
            ['id' => 'month-late', 'madeAt' => $at(2025, 2, 27, 10)],
            ['id' => 'other-month', 'madeAt' => $at(2025, 1, 5, 10)],
        ];

        $delete = Retention::prune($versions, $now, new VersionsConfig(30, 365));

        sort($delete);
        self::assertSame(['day-early', 'month-early'], $delete);
    }

    public function testTakesItsPeriodsFromTheConfig(): void
    {
        // Noon, so that both versions are on the same day.
        $now = 100 * self::DAY + intdiv(self::DAY, 2);
        $versions = [
            ['id' => 'a', 'madeAt' => $now - 3 * self::DAY - 1000],
            ['id' => 'b', 'madeAt' => $now - 3 * self::DAY],
        ];

        self::assertSame([], Retention::prune($versions, $now, new VersionsConfig(7, 365)));
        self::assertSame(['a'], Retention::prune($versions, $now, new VersionsConfig(1, 365)));
    }

    public function testReadsThePeriodsFromConfigPhpWithDefaults(): void
    {
        self::assertEquals(new VersionsConfig(30, 365), VersionsConfig::fromArray(null));
        self::assertEquals(new VersionsConfig(7, 90), VersionsConfig::fromArray(['keep_all_days' => 7, 'keep_daily_days' => 90]));
        // Daily never ends before "all" does, and nonsense keeps the default.
        self::assertEquals(new VersionsConfig(60, 60), VersionsConfig::fromArray(['keep_all_days' => 60, 'keep_daily_days' => 10]));
        self::assertEquals(new VersionsConfig(30, 365), VersionsConfig::fromArray(['keep_all_days' => 0, 'keep_daily_days' => 'x']));
    }
}
