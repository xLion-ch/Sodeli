<?php

declare(strict_types=1);

namespace Sodeli\Http;

/**
 * Until when a request may work on something long, such as an update's steps: a Unix time, $seconds from now, but
 * well within PHP's max_execution_time, which a webspace may set low.
 */
final class TimeBudget
{
    public static function deadline(int $seconds): int
    {
        $limit = (int) ini_get('max_execution_time');
        if ($limit > 0) {
            $seconds = min($seconds, max(1, intdiv($limit * 2, 3)));
        }

        return time() + $seconds;
    }
}
