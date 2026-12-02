<?php

declare(strict_types=1);

namespace Sodeli\Sync;

/**
 * Fractional position keys, as app/src/store/position.ts makes them (and tested on the same cases, tests/fixtures/
 * positions.json): for records the server makes in a parent's order, such as a row made in a calendar app at its
 * database's end. Keys are base-62 digits in ASCII order, read as fractions, which never end in "0".
 */
final class Position
{
    public const string PATTERN = '/^[0-9A-Za-z]*[1-9A-Za-z]$/';

    private const string DIGITS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
    private const int BASE = 62;

    /** A key between `$before` and `$after`, either of which may be null for the start or the end. */
    public static function between(?string $before, ?string $after): string
    {
        foreach ([$before, $after] as $key) {
            if ($key !== null && preg_match(self::PATTERN, $key) !== 1) {
                throw new \InvalidArgumentException("Not a position: {$key}");
            }
        }
        if ($before !== null && $after !== null && strcmp($before, $after) >= 0) {
            throw new \InvalidArgumentException("{$before} isn't before {$after}");
        }
        if ($before === null && $after === null) {
            return self::DIGITS[self::BASE / 2];
        }
        if ($before === null) {
            return self::decrement((string) $after);
        }
        if ($after === null) {
            return self::increment($before);
        }

        return self::midpoint($before, $after);
    }

    /** A short key after `$a`. */
    private static function increment(string $a): string
    {
        if ($a === '') {
            return self::DIGITS[self::BASE / 2];
        }
        $digit = strpos(self::DIGITS, $a[0]);
        assert($digit !== false);

        return $digit < self::BASE - 1 ? self::DIGITS[$digit + 1] : self::DIGITS[self::BASE - 1] . self::increment(substr($a, 1));
    }

    /** A short key before `$b`, which never ends in "0". */
    private static function decrement(string $b): string
    {
        $digit = strpos(self::DIGITS, $b[0]);
        assert($digit !== false);
        if ($digit > 1) {
            return self::DIGITS[$digit - 1];
        }
        if ($digit === 1) {
            return strlen($b) > 1 ? self::DIGITS[1] : self::DIGITS[0] . self::DIGITS[self::BASE - 1];
        }

        return self::DIGITS[0] . self::decrement(substr($b, 1));
    }

    /** A key between $a ("" for 0) and $b (null for 1). */
    private static function midpoint(string $a, ?string $b): string
    {
        if ($b !== null) {
            // The common prefix stays, and the rest is placed between the rests.
            $n = 0;
            while ($n < strlen($b) && ($a[$n] ?? '0') === $b[$n]) {
                $n++;
            }
            if ($n > 0) {
                return substr($b, 0, $n) . self::midpoint(substr($a, $n), substr($b, $n));
            }
        }
        $digitA = $a !== '' ? (int) strpos(self::DIGITS, $a[0]) : 0;
        $digitB = $b !== null ? (int) strpos(self::DIGITS, $b[0]) : self::BASE;
        if ($digitB - $digitA > 1) {
            return self::DIGITS[(int) round(($digitA + $digitB) / 2)];
        }
        // Adjacent digits: b's first digit alone is between them if b has more digits, else go one digit deeper after a's.
        if ($b !== null && strlen($b) > 1) {
            return $b[0];
        }

        return self::DIGITS[$digitA] . self::midpoint(substr($a, 1), null);
    }
}
