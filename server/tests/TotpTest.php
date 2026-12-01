<?php

declare(strict_types=1);

namespace Sodeli\Tests;

use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;
use Sodeli\Account\Totp;

final class TotpTest extends TestCase
{
    /** RFC 6238's secret for SHA1: "12345678901234567890". */
    private const string RFC_SECRET = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';

    /** @return iterable<array{int, string}> RFC 6238, appendix B, SHA1 */
    public static function rfcVectors(): iterable
    {
        yield [59, '94287082'];
        yield [1111111109, '07081804'];
        yield [1111111111, '14050471'];
        yield [1234567890, '89005924'];
        yield [2000000000, '69279037'];
        yield [20000000000, '65353130'];
    }

    #[DataProvider('rfcVectors')]
    public function testMakesTheCodesOfRfc6238(int $time, string $code): void
    {
        self::assertSame($code, Totp::code(self::RFC_SECRET, Totp::step($time), 8));
    }

    public function testEncodesBase32BothWays(): void
    {
        self::assertSame(self::RFC_SECRET, Totp::base32Encode('12345678901234567890'));
        self::assertSame('12345678901234567890', Totp::base32Decode(self::RFC_SECRET));
        self::assertSame('MZXW6YQ', Totp::base32Encode('foob'));
        self::assertSame('foob', Totp::base32Decode('mzxw6yq='));
    }

    public function testAcceptsTheStepsAroundNowOnly(): void
    {
        $secret = Totp::createSecret();
        $time = 1_800_000_000;
        $now = Totp::step($time);

        self::assertSame($now, Totp::verify($secret, Totp::code($secret, $now), $time));
        self::assertSame($now - 1, Totp::verify($secret, Totp::code($secret, $now - 1), $time));
        self::assertSame($now + 1, Totp::verify($secret, Totp::code($secret, $now + 1), $time));
        self::assertNull(Totp::verify($secret, Totp::code($secret, $now - 2), $time));
        self::assertSame($now, Totp::verify($secret, ' ' . substr(Totp::code($secret, $now), 0, 3) . ' ' . substr(Totp::code($secret, $now), 3), $time));
        self::assertNull(Totp::verify($secret, 'abcdef', $time));
    }

    public function testAcceptsACodeOnce(): void
    {
        $secret = Totp::createSecret();
        $time = 1_800_000_000;
        $code = Totp::code($secret, Totp::step($time));

        $step = Totp::verify($secret, $code, $time);

        self::assertNull(Totp::verify($secret, $code, $time, $step));
    }

    public function testMakesTheLinkForAuthenticatorApps(): void
    {
        self::assertSame(
            'otpauth://totp/Sodeli:ada%40example.com?secret=ABC&issuer=Sodeli&algorithm=SHA1&digits=6&period=30',
            Totp::uri('ABC', 'ada@example.com'),
        );
    }
}
