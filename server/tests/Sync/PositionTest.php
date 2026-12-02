<?php

declare(strict_types=1);

namespace Sodeli\Tests\Sync;

use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;
use Sodeli\Sync\Position;

final class PositionTest extends TestCase
{
    #[DataProvider('cases')]
    public function testMakesTheKeysTheAppMakes(?string $before, ?string $after, string $key): void
    {
        self::assertSame($key, Position::between($before, $after));
    }

    public function testRefusesWhatIsntAPosition(): void
    {
        $this->expectException(\InvalidArgumentException::class);
        Position::between('a0', null);
    }

    public function testRefusesKeysOutOfOrder(): void
    {
        $this->expectException(\InvalidArgumentException::class);
        Position::between('b', 'a');
    }

    /** @return iterable<string, array{string|null, string|null, string}> app/src/store/position.test.ts's too */
    public static function cases(): iterable
    {
        $fixtures = json_decode((string) file_get_contents(dirname(__DIR__) . '/fixtures/positions.json'), true, flags: JSON_THROW_ON_ERROR);
        assert(is_array($fixtures) && is_array($fixtures['cases']));
        foreach ($fixtures['cases'] as $case) {
            assert(is_array($case) && is_string($case['key']));
            $before = is_string($case['before']) ? $case['before'] : null;
            $after = is_string($case['after']) ? $case['after'] : null;
            yield ($before ?? 'start') . ' to ' . ($after ?? 'end') => [$before, $after, $case['key']];
        }
    }
}
