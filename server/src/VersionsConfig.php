<?php

declare(strict_types=1);

namespace Sodeli;

/**
 * How long pages' versions are kept (config.php's `versions`): every version for `allDays`, then the last one per day
 * until `dailyDays`, then the last one per month.
 */
final readonly class VersionsConfig
{
    public function __construct(
        public int $allDays = 30,
        public int $dailyDays = 365,
    ) {}

    /** From config.php's `versions` array; missing or invalid values keep their defaults. */
    public static function fromArray(mixed $values): self
    {
        $values = is_array($values) ? $values : [];
        $default = new self();
        $all = self::days($values['keep_all_days'] ?? null) ?? $default->allDays;
        $daily = self::days($values['keep_daily_days'] ?? null) ?? $default->dailyDays;

        return new self($all, max($all, $daily));
    }

    private static function days(mixed $value): ?int
    {
        return is_int($value) && $value >= 1 && $value <= 36500 ? $value : null;
    }
}
