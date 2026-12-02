<?php

declare(strict_types=1);

namespace Sodeli\Tests\CalDav;

use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;
use Sodeli\CalDav\Database;
use Sodeli\CalDav\Filters;
use Sodeli\CalDav\Row;

/** @phpstan-import-type Filter from Filters */
final class FiltersTest extends TestCase
{
    /**
     * @param list<Filter> $filters
     * @param list<string> $rows
     */
    #[DataProvider('cases')]
    public function testFiltersAsTheAppDoes(array $filters, array $rows): void
    {
        $fixtures = self::fixtures();
        $database = Database::fromRecords($fixtures['database'], $fixtures['records']);
        self::assertNotNull($database);

        $shown = Filters::rows($database, Filters::fromField($filters));

        self::assertSame($rows, array_map(static fn(Row $row): string => $row->id, $shown));
    }

    public function testKnowsADatabaseFromAPage(): void
    {
        self::assertNull(Database::fromRecords('r1', self::fixtures()['records']));
        self::assertNull(Database::fromRecords('nowhere', self::fixtures()['records']));
    }

    /** @return iterable<string, array{list<Filter>, list<string>}> */
    public static function cases(): iterable
    {
        foreach (self::fixtures()['cases'] as $index => $case) {
            $first = $case['filters'][0] ?? null;
            $name = $first === null ? 'none' : "{$first['column']} {$first['op']} " . json_encode($first['value']);
            yield "{$index}: {$name}" => [$case['filters'], $case['rows']];
        }
    }

    /**
     * The cases app/src/database/query.test.ts is tested on too.
     *
     * @return array{
     *     database: string,
     *     records: list<array{id: string, type: string, fields: array<string, mixed>}>,
     *     cases: list<array{filters: list<Filter>, rows: list<string>}>,
     * }
     */
    private static function fixtures(): array
    {
        /** @phpstan-ignore return.type (the file's shape is the fixtures', which the TypeScript tests read too) */
        return json_decode((string) file_get_contents(dirname(__DIR__) . '/fixtures/calendar-filters.json'), true, flags: JSON_THROW_ON_ERROR);
    }
}
