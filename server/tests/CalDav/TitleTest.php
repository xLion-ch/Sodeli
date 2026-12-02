<?php

declare(strict_types=1);

namespace Sodeli\Tests\CalDav;

use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;
use Sodeli\CalDav\Title;

/**
 * @phpstan-import-type Part from Title
 * @phpstan-import-type TitleProperty from Title
 */
final class TitleTest extends TestCase
{
    /**
     * @param list<Part>           $template
     * @param array<string, mixed> $cells
     */
    #[DataProvider('renders')]
    public function testRenders(array $template, string $title, array $cells, string $summary): void
    {
        self::assertSame($summary, Title::render($template, $title, $cells, self::fixtures()['properties']));
    }

    /**
     * @param list<Part>           $template
     * @param array<string, mixed> $cells
     */
    #[DataProvider('parses')]
    public function testParses(array $template, string $summary, ?string $title, array $cells): void
    {
        $expected = $title === null ? ['cells' => $cells] : ['title' => $title, 'cells' => $cells];

        $parsed = Title::parse($template, $summary, self::fixtures()['properties']);
        ksort($expected);
        ksort($parsed);

        self::assertSame($expected, $parsed);
    }

    /** @return iterable<string, array{list<Part>, string, array<string, mixed>, string}> */
    public static function renders(): iterable
    {
        foreach (self::fixtures()['renders'] as $index => $case) {
            yield "{$index}: {$case['summary']}" => [$case['template'], $case['title'], $case['cells'], $case['summary']];
        }
    }

    /** @return iterable<string, array{list<Part>, string, string|null, array<string, mixed>}> */
    public static function parses(): iterable
    {
        foreach (self::fixtures()['parses'] as $index => $case) {
            yield "{$index}: {$case['summary']}" => [$case['template'], $case['summary'], $case['title'] ?? null, $case['cells']];
        }
    }

    /**
     * The cases app/src/database/calendarTitle.test.ts is tested on too.
     *
     * @return array{
     *     properties: list<TitleProperty>,
     *     renders: list<array{template: list<Part>, title: string, cells: array<string, mixed>, summary: string}>,
     *     parses: list<array{template: list<Part>, summary: string, title?: string, cells: array<string, mixed>}>,
     * }
     */
    private static function fixtures(): array
    {
        /** @phpstan-ignore return.type (the file's shape is the fixtures', which the TypeScript tests read too) */
        return json_decode((string) file_get_contents(dirname(__DIR__) . '/fixtures/calendar-titles.json'), true, flags: JSON_THROW_ON_ERROR);
    }
}
