<?php

declare(strict_types=1);

namespace Sodeli\Tests;

use Sodeli\Account\Limit;
use Sodeli\Account\Throttle;

final class ThrottleTest extends DatabaseTestCase
{
    public function testAttemptsUnderWayCountBeforeTheyFail(): void
    {
        $throttle = new Throttle($this->pdo);
        $limits = [new Limit('key', 3)];

        // Three at once, none of them done yet: a fourth is one too many.
        $under = [$throttle->attempt($limits), $throttle->attempt($limits), $throttle->attempt($limits)];
        self::assertNotContains(null, $under);
        self::assertNull($throttle->attempt($limits));
        // One refused doesn't count; one that succeeded no longer does.
        self::assertSame(3, $throttle->count('key'));
        $under[0]?->succeeded();
        self::assertSame(2, $throttle->count('key'));
        self::assertNotNull($throttle->attempt($limits));
    }

    public function testCountsOnceAgainstEachKeyAndRefusesPastAnyLimit(): void
    {
        $throttle = new Throttle($this->pdo);
        $throttle->attempt([new Limit('a', 1), new Limit('b', 5)]);

        self::assertSame(1, $throttle->count('a'));
        self::assertSame(1, $throttle->count('b'));
        self::assertNull($throttle->attempt([new Limit('a', 1), new Limit('b', 5)]));
        self::assertSame(1, $throttle->count('b'));
    }

    public function testALimitCountsWithinItsOwnWindow(): void
    {
        $throttle = new Throttle($this->pdo);
        $this->pdo->exec("INSERT INTO throttle (key_hash, attempted_at) VALUES ('" . hash('sha256', 'key') . "', UTC_TIMESTAMP() - INTERVAL 2 HOUR)");

        self::assertNotNull($throttle->attempt([new Limit('key', 1)]));
        self::assertNull($throttle->attempt([new Limit('key', 2, Throttle::LONGEST_SECONDS)]));
    }
}
