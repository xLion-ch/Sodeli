<?php

declare(strict_types=1);

namespace Sodeli\Tests;

use PHPUnit\Framework\TestCase;
use Sodeli\Http\AfterResponse;

final class AfterResponseTest extends TestCase
{
    public function testDoesTheWorkAfterTheAnswerWherePhpCanEndItFirst(): void
    {
        /** @var \ArrayObject<int, string> $done */
        $done = new \ArrayObject();
        $after = new AfterResponse(true);
        $after->evenly(static function () use ($done): void {
            $done[] = 'email';
        }, microtime(true));
        $after->evenly(null, microtime(true));

        self::assertCount(0, $done);
        $after->run();
        self::assertSame(['email'], $done->getArrayCopy());
        // Once.
        $after->run();
        self::assertCount(1, $done);
    }

    public function testElseDoesItAtOnceAndAnswersAfterAsLongEitherWay(): void
    {
        /** @var \ArrayObject<int, string> $done */
        $done = new \ArrayObject();
        $after = new AfterResponse(false, 0.2);
        foreach ([null, static function () use ($done): void {
            $done[] = 'email';
            usleep(50_000);
        }] as $task) {
            $started = microtime(true);
            $after->evenly($task, $started);
            self::assertEqualsWithDelta(0.2, microtime(true) - $started, 0.05);
        }
        self::assertSame(['email'], $done->getArrayCopy());
    }

    public function testAFailingTaskDoesntStopTheOthers(): void
    {
        /** @var \ArrayObject<int, string> $done */
        $done = new \ArrayObject();
        $after = new AfterResponse(true);
        $after->evenly(static fn() => throw new \RuntimeException('SMTP is down'), microtime(true));
        $after->evenly(static function () use ($done): void {
            $done[] = 'second';
        }, microtime(true));

        $log = ini_set('error_log', '/dev/null');
        $after->run();
        ini_set('error_log', (string) $log);

        self::assertSame(['second'], $done->getArrayCopy());
    }
}
