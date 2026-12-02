<?php

declare(strict_types=1);

namespace Sodeli\Tests\CalDav;

use PHPUnit\Framework\TestCase;
use Sodeli\CalDav\Calendar;
use Sodeli\CalDav\Database;
use Sodeli\CalDav\Notes;
use Sodeli\CalDav\Row;

/** @phpstan-import-type Block from Notes */
final class NotesTest extends TestCase
{
    private const string NOTES = "Status: Open\nTags: Home, Work\nNote: -\nCount: 3\nLink: https://a.example\nFiles: a.pdf\nSprint: Sprint 1\nStart: 2026-12-01 14:30\n\n"
        . "Hello world\n## Plan\n- Milk\n  - Oat\n[x] Done thing\n1. First\n2. Second";

    private Database $database;
    private Calendar $calendar;
    private Row $row;

    protected function setUp(): void
    {
        $property = self::property(...);
        $database = Database::fromRecords('db', [
            ['id' => 'db', 'type' => 'page', 'fields' => ['kind' => 'database', 'title' => 'Tasks']],
            ['id' => 's1', 'type' => 'page', 'fields' => ['parent' => 'db2', 'title' => 'Sprint 1']],
            $property('due', 'date', 'a'),
            $property('done', 'checkbox', 'b'),
            $property('status', 'select', 'c', ['options' => [['id' => 'open', 'name' => 'Open', 'color' => 'blue'], ['id' => 'closed', 'name' => 'Closed', 'color' => 'green']]]),
            $property('tags', 'multiSelect', 'd', ['options' => [['id' => 'home', 'name' => 'Home', 'color' => 'red'], ['id' => 'work', 'name' => 'Work', 'color' => 'teal']]]),
            $property('note', 'text', 'e'),
            $property('count', 'number', 'f'),
            $property('link', 'url', 'g'),
            $property('files', 'file', 'h'),
            $property('sprint', 'relation', 'i', ['target' => 'db2']),
            $property('start', 'date', 'j'),
            ['id' => 'r1', 'type' => 'page', 'fields' => [
                'parent' => 'db',
                'title' => 'Buy milk',
                'position' => 'a',
                'v_due' => ['start' => '2026-12-01', 'end' => null],
                'v_done' => true,
                'v_status' => 'open',
                'v_tags' => ['home', 'work'],
                'v_count' => 3,
                'v_link' => 'https://a.example',
                'v_files' => [['url' => 'sodeli-file:AAAAAAAAAAAAAAAAAAAAAA', 'name' => 'a.pdf']],
                'v_sprint' => ['s1'],
                'v_start' => ['start' => '2026-12-01T14:30+01:00', 'end' => null],
            ]],
        ]);
        self::assertNotNull($database);
        $this->database = $database;
        $calendar = Calendar::fromFields('space', 'cal', ['database' => 'db', 'date' => 'due', 'title' => [['column' => 'done'], ' ', ['column' => 'title']]]);
        self::assertNotNull($calendar);
        $this->calendar = $calendar;
        $this->row = $database->rows[0];
    }

    public function testShowsThePropertiesAndThePage(): void
    {
        self::assertSame(self::NOTES, Notes::render($this->calendar, $this->database, $this->row, self::blocks()));
    }

    public function testShowsAnEmptyPageAsThePropertiesAlone(): void
    {
        self::assertSame(strstr(self::NOTES, "\n\n", true), Notes::render($this->calendar, $this->database, $this->row, []));
    }

    public function testChangesNothingForNotesUnchanged(): void
    {
        self::assertSame(['cells' => [], 'blocks' => []], Notes::read($this->calendar, $this->database, $this->row, self::blocks(), str_replace("\n", "\r\n", self::NOTES) . "\n\n"));
    }

    public function testSetsTheCellsOfLinesChanged(): void
    {
        $notes = "status: closed\nTags: work\nNote: Call first\nCount: 4,5\nLink: -\nFiles: b.pdf\nSprint: -\nStart: 2026-12-02 09:00 → 2026-12-02 10:30\n\nHello world";

        $read = Notes::read($this->calendar, $this->database, $this->row, [], $notes);

        self::assertSame([
            'status' => 'closed',
            'tags' => ['work'],
            'note' => 'Call first',
            'count' => 4.5,
            'link' => null,
            'start' => ['start' => '2026-12-02T09:00+01:00', 'end' => '2026-12-02T10:30+01:00'],
        ], $read['cells']);
    }

    public function testIgnoresWhatDoesntParse(): void
    {
        $read = Notes::read($this->calendar, $this->database, $this->row, [], "Status: Blocked\nTags: Home, Elsewhere\nCount: many\nStart: tomorrow\nDone: x");

        self::assertSame([], $read['cells']);
    }

    public function testRewritesOnlyTheLinesChanged(): void
    {
        $notes = strstr(self::NOTES, "\n\n", true) . "\n\n# Hello there\n- Milk\n  - Oat\n  - Soy\n- Bread\n[ ] Done thing\n1. First\n2. Second";

        $writes = Notes::read($this->calendar, $this->database, $this->row, self::blocks(), $notes)['blocks'];

        $byRecord = [];
        foreach ($writes as $write) {
            $byRecord[$write['record']] = $write['set'];
        }
        // "Hello world" became a heading, "## Plan" went, "[x]" became "[ ]", and two lines are new.
        self::assertSame(['p1', 'h1', 'c1'], array_values(array_intersect(array_keys($byRecord), ['p1', 'h1', 'b1', 'b2', 'c1', 'n1', 'n2', 'end'])));
        self::assertSame('heading', $byRecord['p1']['kind']);
        self::assertEquals((object) ['level' => 1], $byRecord['p1']['props']);
        self::assertEquals([['type' => 'text', 'text' => 'Hello there', 'styles' => new \stdClass()]], $byRecord['p1']['content']);
        self::assertSame(['deleted' => true], $byRecord['h1']);
        self::assertSame('checkListItem', $byRecord['c1']['kind']);
        self::assertEquals((object) ['checked' => false, 'extra' => 'kept'], $byRecord['c1']['props']);
        self::assertNull($byRecord['c1']['remindAt']);
        $new = array_values(array_filter($writes, static fn(array $write): bool => !in_array($write['record'], ['p1', 'h1', 'c1'], true)));
        self::assertCount(2, $new);
        // "  - Soy" after "  - Oat", under "- Milk"; "- Bread" after "- Milk", at the top.
        self::assertSame(['page' => 'r1', 'parent' => 'b1', 'kind' => 'bulletListItem'], array_intersect_key($new[0]['set'], ['page' => 1, 'parent' => 1, 'kind' => 1]));
        self::assertGreaterThan('V', $new[0]['set']['position']);
        self::assertSame(['page' => 'r1', 'parent' => null, 'kind' => 'bulletListItem'], array_intersect_key($new[1]['set'], ['page' => 1, 'parent' => 1, 'kind' => 1]));
        self::assertGreaterThan('c', $new[1]['set']['position']);
        self::assertLessThan('d', $new[1]['set']['position']);
    }

    public function testMakesThePageOfNewNotes(): void
    {
        $writes = Notes::read($this->calendar, $this->database, $this->row, [], "Just text\n\n# Heading")['blocks'];

        self::assertSame(['paragraph', 'paragraph', 'heading'], array_map(static fn(array $write): mixed => $write['set']['kind'] ?? null, $writes));
        self::assertSame([], $writes[1]['set']['content']);
        self::assertSame(null, $writes[0]['set']['parent']);
    }

    /**
     * @param array<string, mixed> $more
     *
     * @return array{id: string, type: string, fields: array<string, mixed>}
     */
    private static function property(string $id, string $type, string $position, array $more = []): array
    {
        /** @var array<string, mixed> $fields */
        $fields = ['database' => 'db', 'name' => ucfirst($id), 'type' => $type, 'position' => $position] + $more;

        return ['id' => $id, 'type' => 'property', 'fields' => $fields];
    }

    /** @return list<Block> */
    private static function blocks(): array
    {
        $text = static fn(string $text): array => [['type' => 'text', 'text' => $text, 'styles' => []]];

        return [
            ['id' => 'p1', 'fields' => ['page' => 'r1', 'parent' => null, 'position' => 'a', 'kind' => 'paragraph', 'props' => [], 'content' => [['type' => 'text', 'text' => 'Hello ', 'styles' => ['bold' => true]], ['type' => 'link', 'href' => 'https://x.example', 'content' => $text('world')]]]],
            ['id' => 'h1', 'fields' => ['page' => 'r1', 'parent' => null, 'position' => 'b', 'kind' => 'heading', 'props' => ['level' => 2], 'content' => $text('Plan')]],
            ['id' => 'b1', 'fields' => ['page' => 'r1', 'parent' => null, 'position' => 'c', 'kind' => 'bulletListItem', 'props' => [], 'content' => $text('Milk')]],
            ['id' => 'b2', 'fields' => ['page' => 'r1', 'parent' => 'b1', 'position' => 'V', 'kind' => 'bulletListItem', 'props' => [], 'content' => $text('Oat')]],
            ['id' => 'c1', 'fields' => ['page' => 'r1', 'parent' => null, 'position' => 'd', 'kind' => 'checkListItem', 'props' => ['checked' => true, 'extra' => 'kept'], 'content' => [...$text('Done thing'), ['type' => 'dueDate', 'props' => ['date' => '']]], 'remindAt' => 5]],
            ['id' => 'n1', 'fields' => ['page' => 'r1', 'parent' => null, 'position' => 'e', 'kind' => 'numberedListItem', 'props' => [], 'content' => $text('First')]],
            ['id' => 'n2', 'fields' => ['page' => 'r1', 'parent' => null, 'position' => 'f', 'kind' => 'numberedListItem', 'props' => [], 'content' => $text('Second')]],
            ['id' => 'gone', 'fields' => ['page' => 'r1', 'parent' => null, 'position' => 'g', 'kind' => 'paragraph', 'deleted' => true, 'content' => $text('Deleted')]],
            ['id' => 'end', 'fields' => ['page' => 'r1', 'parent' => null, 'position' => 'h', 'kind' => 'paragraph', 'props' => [], 'content' => []]],
        ];
    }
}
