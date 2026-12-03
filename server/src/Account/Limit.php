<?php

declare(strict_types=1);

namespace Sodeli\Account;

/** One of Throttle's limits: at most `$max` attempts against `$key` count within `$seconds`. */
final readonly class Limit
{
    public function __construct(
        public string $key,
        public int $max,
        public int $seconds = Throttle::WINDOW_SECONDS,
    ) {
        if ($seconds < 1 || $seconds > Throttle::LONGEST_SECONDS) {
            throw new \InvalidArgumentException("A limit's window is 1 to " . Throttle::LONGEST_SECONDS . ' seconds');
        }
    }
}
