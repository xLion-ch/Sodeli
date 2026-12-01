<?php

declare(strict_types=1);

namespace Sodeli\Account;

/**
 * Random tokens for links and devices: 256 bits, URL-safe, of which the database keeps only the SHA-256, in hex.
 */
final class Tokens
{
    public static function create(): string
    {
        return rtrim(strtr(base64_encode(random_bytes(32)), '+/', '-_'), '=');
    }

    public static function hash(#[\SensitiveParameter] string $token): string
    {
        return hash('sha256', $token);
    }

    /** Whether it can be a token at all, before any lookup. */
    public static function isWellFormed(string $token): bool
    {
        return preg_match('/^[A-Za-z0-9_-]{43}$/', $token) === 1;
    }

    /** A DATETIME, which is UTC (ConnectionFactory), as ISO 8601. */
    public static function isoTime(string $datetime): string
    {
        return str_replace(' ', 'T', $datetime) . 'Z';
    }
}
