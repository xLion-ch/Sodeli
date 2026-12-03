<?php

declare(strict_types=1);

namespace Sodeli\Tests;

use PHPUnit\Framework\TestCase;
use Sodeli\Http\ClientAddress;

final class ClientAddressTest extends TestCase
{
    public function testCountsAnIpv6AddressByItsSlash64(): void
    {
        self::assertSame('2001:db8:1:2::/64', ClientAddress::range('2001:db8:1:2:aaaa:bbbb:cccc:dddd'));
        self::assertSame('2001:db8:1:2::/64', ClientAddress::range('2001:DB8:1:2::1'));
        self::assertSame('::/64', ClientAddress::range('::1'));
    }

    public function testKeepsAnIpv4AddressAsItIs(): void
    {
        self::assertSame('192.0.2.7', ClientAddress::range('192.0.2.7'));
        self::assertSame('192.0.2.7', ClientAddress::range('::ffff:192.0.2.7'));
        self::assertSame('unknown', ClientAddress::range('unknown'));
    }
}
