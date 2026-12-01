<?php

declare(strict_types=1);

namespace Sodeli\Account;

/**
 * Time-based one-time passwords (RFC 6238, on HOTP, RFC 4226), as authenticator apps make them: HMAC-SHA1, 6 digits,
 * a new code every 30 seconds. A code of the step before or after counts too, for clocks that are a little off.
 */
final class Totp
{
    public const int STEP_SECONDS = 30;

    private const string BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

    /** A new secret, 160 bits as RFC 4226 recommends, in base32 as apps expect it. */
    public static function createSecret(): string
    {
        return self::base32Encode(random_bytes(20));
    }

    /** The code for a time step. */
    public static function code(string $secret, int $step, int $digits = 6): string
    {
        $hmac = hash_hmac('sha1', pack('J', $step), self::base32Decode($secret), true);
        $offset = ord($hmac[19]) & 0x0F;
        $binary = ((ord($hmac[$offset]) & 0x7F) << 24)
            | (ord($hmac[$offset + 1]) << 16)
            | (ord($hmac[$offset + 2]) << 8)
            | ord($hmac[$offset + 3]);

        return str_pad((string) ($binary % 10 ** $digits), $digits, '0', STR_PAD_LEFT);
    }

    public static function step(int $time): int
    {
        return intdiv($time, self::STEP_SECONDS);
    }

    /**
     * The time step whose code $code is, around $time, or null. A step at or before $lastStep doesn't count, so that a
     * code works once.
     */
    public static function verify(string $secret, string $code, int $time, ?int $lastStep = null): ?int
    {
        $code = preg_replace('/\s+/', '', $code) ?? '';
        if (preg_match('/^\d{6}$/', $code) !== 1) {
            return null;
        }
        $now = self::step($time);
        foreach ([$now, $now - 1, $now + 1] as $step) {
            if (($lastStep === null || $step > $lastStep) && hash_equals(self::code($secret, $step), $code)) {
                return $step;
            }
        }

        return null;
    }

    /** The link an authenticator app reads from a QR code. */
    public static function uri(string $secret, string $account, string $issuer = 'Sodeli'): string
    {
        return 'otpauth://totp/' . rawurlencode($issuer) . ':' . rawurlencode($account)
            . '?' . http_build_query(['secret' => $secret, 'issuer' => $issuer, 'algorithm' => 'SHA1', 'digits' => 6, 'period' => self::STEP_SECONDS], '', '&', PHP_QUERY_RFC3986);
    }

    public static function base32Encode(string $bytes): string
    {
        $bits = '';
        foreach (str_split($bytes) as $byte) {
            $bits .= str_pad(decbin(ord($byte)), 8, '0', STR_PAD_LEFT);
        }
        $encoded = '';
        foreach (str_split($bits, 5) as $chunk) {
            $encoded .= self::BASE32[(int) bindec(str_pad($chunk, 5, '0'))];
        }

        return $encoded;
    }

    public static function base32Decode(string $encoded): string
    {
        $bits = '';
        foreach (str_split(strtoupper(rtrim($encoded, '='))) as $char) {
            $value = strpos(self::BASE32, $char);
            if ($value === false) {
                throw new \InvalidArgumentException('Not base32');
            }
            $bits .= str_pad(decbin($value), 5, '0', STR_PAD_LEFT);
        }
        $bytes = '';
        foreach (str_split($bits, 8) as $chunk) {
            if (strlen($chunk) === 8) {
                $bytes .= chr((int) bindec($chunk));
            }
        }

        return $bytes;
    }
}
