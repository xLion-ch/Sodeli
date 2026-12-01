<?php

declare(strict_types=1);

namespace Sodeli\Mail;

/** The languages emails are written in, the app's: English, German, French and Italian. */
final class Language
{
    public const array ALL = ['en', 'de', 'fr', 'it'];

    /** One of them, or English for anything else. */
    public static function of(mixed $value): string
    {
        $code = is_string($value) ? strtolower(substr(trim($value), 0, 2)) : '';

        return in_array($code, self::ALL, true) ? $code : 'en';
    }

    /** The first of them an Accept-Language header asks for, by its weights; English for none. */
    public static function fromHeader(string $header): string
    {
        $wanted = [];
        foreach (explode(',', $header) as $index => $part) {
            $pieces = explode(';', trim($part));
            $code = strtolower(substr(trim($pieces[0]), 0, 2));
            $weight = 1.0;
            foreach (array_slice($pieces, 1) as $parameter) {
                if (preg_match('/^\s*q\s*=\s*([0-9.]+)\s*$/', $parameter, $match) === 1) {
                    $weight = (float) $match[1];
                }
            }
            if (in_array($code, self::ALL, true) && $weight > 0) {
                // The order breaks ties: the earlier first.
                $wanted[] = ['code' => $code, 'weight' => $weight, 'index' => $index];
            }
        }
        usort($wanted, static fn(array $a, array $b): int => [$b['weight'], $a['index']] <=> [$a['weight'], $b['index']]);

        return $wanted[0]['code'] ?? 'en';
    }
}
