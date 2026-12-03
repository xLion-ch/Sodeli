<?php

declare(strict_types=1);

namespace Sodeli\CalDav;

use Sodeli\Sync\Position;
use Sodeli\Sync\ServerWrites;

/**
 * An event's notes: the row's properties that its title and its date don't show, "Property: value" one per line
 * ("Property: -" when empty), then a blank line and the row's page as Markdown-like plain text, a line per block.
 *
 * Edited in a calendar app, the lines of texts, numbers, selects, multi-selects (comma-separated), checkboxes ("x"
 * or "-"), links and dates ("2026-12-01", "2026-12-01 14:30", either with " → " and an end) set their cells; what
 * doesn't parse is ignored, and files, images and relations are read-only. The text after them is compared with the
 * page's, line by line: only the blocks of lines that changed are rewritten, as plain paragraphs, bullets ("- "),
 * check list items ("[ ] ", "[x] "), headings ("# "), numbered items ("1. ") or quotes ("> "), losing their styles and
 * links; blocks whose lines went are deleted, and new lines are new blocks. The others are kept as they are. Notes
 * left out of an event (calendar apps send none when they're emptied) change nothing.
 *
 * @phpstan-type Block array{id: string, fields: array<string, mixed>}
 * @phpstan-type Line array{id: string, parent: string|null, position: string, kind: string, props: array<string, mixed>, text: string, remindAt: mixed}
 */
final class Notes
{
    private const string EMPTY = '-';
    private const array CHECKED = ['x', 'X', '✓'];

    /** @param list<Block> $blocks the row's page's blocks */
    public static function render(Calendar $calendar, Database $database, Row $row, array $blocks): string
    {
        $lines = [];
        foreach (self::shown($calendar, $database) as $property) {
            $lines[] = $property->name . ': ' . self::value($database, $property, $row->cells[$property->id] ?? null);
        }
        $text = array_map(static fn(array $line): string => $line['text'], self::lines($database, $blocks));
        if ($text !== []) {
            if ($lines !== []) {
                $lines[] = '';
            }
            array_push($lines, ...$text);
        }

        return implode("\n", $lines);
    }

    /**
     * What edited notes change: the cells of the properties' lines, and the page's blocks.
     *
     * @param list<Block> $blocks the row's page's blocks
     *
     * @return array{cells: array<string, mixed>, blocks: list<array{record: string, type: string, set: array<string, mixed>}>}
     */
    public static function read(Calendar $calendar, Database $database, Row $row, array $blocks, string $notes): array
    {
        $lines = explode("\n", str_replace(["\r\n", "\r"], "\n", $notes));
        $shown = self::shown($calendar, $database);
        usort($shown, static fn(Property $a, Property $b): int => mb_strlen($b->name) <=> mb_strlen($a->name));
        $cells = [];
        $at = 0;
        for (; $at < count($lines); $at++) {
            $property = null;
            foreach ($shown as $candidate) {
                if (mb_strtolower(mb_substr($lines[$at], 0, mb_strlen($candidate->name) + 1)) === mb_strtolower($candidate->name . ':')) {
                    $property = $candidate;
                    break;
                }
            }
            if ($property === null) {
                break;
            }
            $text = trim(mb_substr($lines[$at], mb_strlen($property->name) + 1));
            $current = $row->cells[$property->id] ?? null;
            if ($text !== self::value($database, $property, $current)) {
                $value = self::parse($property, $text, $property->read($current));
                if ($value !== null) {
                    $cells[$property->id] = $value[0];
                }
            }
        }
        if ($at > 0 && $at < count($lines) && trim($lines[$at]) === '') {
            $at++;
        }

        return ['cells' => $cells, 'blocks' => self::blockChanges($database, $row, $blocks, array_slice($lines, $at))];
    }

    /**
     * The properties notes show: the database's, those of the title's tokens and the date's left out.
     *
     * @return list<Property>
     */
    private static function shown(Calendar $calendar, Database $database): array
    {
        $inTitle = [];
        foreach ($calendar->title as $part) {
            if (is_array($part)) {
                $inTitle[$part['column']] = true;
            }
        }
        $date = $calendar->dateProperty($database);

        return array_values(array_filter(
            $database->properties,
            static fn(Property $property): bool => !isset($inTitle[$property->id]) && $property->id !== $date?->id,
        ));
    }

    /** A cell as its line shows it, "-" when it's empty. */
    private static function value(Database $database, Property $property, mixed $raw): string
    {
        $value = $property->read($raw);
        if (Property::isEmpty($value) && $property->type !== 'checkbox') {
            return self::EMPTY;
        }
        $names = static function (array $ids) use ($property): array {
            $names = [];
            foreach ($property->options as $option) {
                if (in_array($option['id'], $ids, true)) {
                    $names[] = $option['name'];
                }
            }

            return $names;
        };
        $text = match ($property->type) {
            'checkbox' => $value === true ? 'x' : self::EMPTY,
            'number' => is_int($value) || is_float($value) ? json_encode($value, JSON_THROW_ON_ERROR) : '',
            'select' => implode('', $names([$value])),
            'multiSelect' => implode(', ', $names(is_array($value) ? $value : [])),
            'relation' => implode(', ', array_map(static fn(mixed $id): string => is_string($id) ? ($database->titles[$id] ?? '') : '', is_array($value) ? $value : [])),
            'image', 'file' => implode(', ', array_map(static fn(mixed $file): string => is_array($file) ? (string) $file['name'] : '', is_array($value) ? $value : [])),
            'date' => is_array($value) ? self::dateText($value) : '',
            default => is_string($value) ? $value : '',
        };

        return trim((string) preg_replace('/\s*\R\s*/u', ' ', $text));
    }

    /** @param array<mixed> $date */
    private static function dateText(array $date): string
    {
        $one = static fn(mixed $value): string => is_string($value) ? str_replace('T', ' ', substr($value, 0, 16)) : '';
        $start = $one($date['start'] ?? null);

        return isset($date['end']) && is_string($date['end']) ? $start . ' → ' . $one($date['end']) : $start;
    }

    /**
     * A line's value as its property's cell, in a list of one; null when it doesn't parse or the property is
     * read-only.
     *
     * @param mixed $current the cell as it's read now
     *
     * @return array{mixed}|null
     */
    private static function parse(Property $property, string $text, mixed $current): ?array
    {
        $empty = $text === '' || $text === self::EMPTY;
        switch ($property->type) {
            case 'text':
            case 'url':
                return [$empty ? null : mb_substr($text, 0, 10_000)];
            case 'number':
                if ($empty) {
                    return [null];
                }
                $number = str_replace([',', "'", ' '], ['.', '', ''], $text);
                if (!is_numeric($number)) {
                    return null;
                }

                return [str_contains($number, '.') || str_contains(strtolower($number), 'e') ? (float) $number : (int) $number];
            case 'checkbox':
                if ($empty) {
                    return [false];
                }

                return in_array($text, self::CHECKED, true) ? [true] : null;
            case 'select':
                if ($empty) {
                    return [null];
                }
                $id = self::option($property, $text);

                return $id === null ? null : [$id];
            case 'multiSelect':
                if ($empty) {
                    return [[]];
                }
                $ids = [];
                foreach (explode(',', $text) as $name) {
                    $id = self::option($property, trim($name));
                    if ($id === null) {
                        return null;
                    }
                    $ids[] = $id;
                }

                return [array_values(array_unique($ids))];
            case 'date':
                if ($empty) {
                    return [null];
                }
                $date = self::parseDate($text, is_array($current) ? $current : null);

                return $date === null ? null : [$date];
            default:
                return null;
        }
    }

    private static function option(Property $property, string $name): ?string
    {
        foreach ($property->options as $option) {
            if (mb_strtolower(trim($option['name'])) === mb_strtolower($name)) {
                return $option['id'];
            }
        }

        return null;
    }

    /**
     * "2026-12-01", "2026-12-01 14:30", either with " → " and an end, as a date value; a time in the offset the cell's
     * start had, else UTC's.
     *
     * @param array<mixed>|null $current
     *
     * @return array{start: string, end: string|null}|null
     */
    private static function parseDate(string $text, ?array $current): ?array
    {
        $moment = '(\d{4}-\d{2}-\d{2})(?:[ T](\d{2}):(\d{2}))?';
        if (preg_match('/^' . $moment . '(?:\s*(?:→|->)\s*' . $moment . ')?$/u', $text, $match) !== 1) {
            return null;
        }
        $offset = '+00:00';
        if (is_string($current['start'] ?? null) && preg_match('/([+-]\d{2}:\d{2})$/', $current['start'], $found) === 1) {
            $offset = $found[1];
        }
        $compose = static function (string $day, string $hours, string $minutes) use ($offset): ?string {
            [$year, $month, $date] = array_map(intval(...), explode('-', $day));
            if (!checkdate($month, $date, $year) || ($hours !== '' && ((int) $hours > 23 || (int) $minutes > 59))) {
                return null;
            }

            return $hours === '' ? $day : "{$day}T{$hours}:{$minutes}{$offset}";
        };
        $start = $compose($match[1], $match[2] ?? '', $match[3] ?? '');
        $end = ($match[4] ?? '') === '' ? null : $compose($match[4], $match[5] ?? '', $match[6] ?? '');
        if ($start === null || (($match[4] ?? '') !== '' && $end === null)) {
            return null;
        }

        return ['start' => $start, 'end' => $end];
    }

    /**
     * The page's blocks outside the trash as lines, in the page's order, nested ones indented; a trailing empty
     * paragraph left out, as the editor keeps one.
     *
     * @param list<Block> $blocks
     *
     * @return list<Line>
     */
    private static function lines(Database $database, array $blocks): array
    {
        $live = [];
        foreach ($blocks as $block) {
            if (($block['fields']['deleted'] ?? null) !== true) {
                $live[$block['id']] = $block['fields'];
            }
        }
        $children = [];
        foreach ($live as $id => $fields) {
            $parent = $fields['parent'] ?? null;
            $parent = is_string($parent) && isset($live[$parent]) && !self::cycles($live, (string) $id) ? $parent : '';
            $children[$parent][] = ['id' => (string) $id, 'position' => Row::position($fields['position'] ?? null)];
        }
        $lines = [];
        $visit = static function (string $parent, int $depth) use (&$visit, &$lines, $children, $live, $database): void {
            $siblings = $children[$parent] ?? [];
            usort($siblings, static fn(array $a, array $b): int => strcmp($a['position'], $b['position']) ?: strcmp($a['id'], $b['id']));
            $number = 0;
            foreach ($siblings as ['id' => $id, 'position' => $position]) {
                $fields = $live[$id];
                $kind = is_string($fields['kind'] ?? null) ? $fields['kind'] : 'paragraph';
                /** @var array<string, mixed> $props */
                $props = is_array($fields['props'] ?? null) ? $fields['props'] : [];
                $number = $kind === 'numberedListItem' ? $number + 1 : 0;
                $lines[] = [
                    'id' => $id,
                    'parent' => $parent === '' ? null : $parent,
                    'position' => $position,
                    'kind' => $kind,
                    'props' => $props,
                    'text' => str_repeat('  ', $depth) . self::blockText($database, $kind, $props, $fields['content'] ?? null, $number),
                    'remindAt' => $fields['remindAt'] ?? null,
                ];
                $visit($id, $depth + 1);
            }
        };
        $visit('', 0);
        while ($lines !== [] && $lines[count($lines) - 1]['text'] === '' && $lines[count($lines) - 1]['kind'] === 'paragraph') {
            array_pop($lines);
        }

        return $lines;
    }

    /** @param array<string|int, array<string, mixed>> $live */
    private static function cycles(array $live, string $id): bool
    {
        $seen = [];
        for ($current = $id; is_string($current) && isset($live[$current]); $current = $live[$current]['parent'] ?? null) {
            if (isset($seen[$current])) {
                return true;
            }
            $seen[$current] = true;
        }

        return false;
    }

    /** @param array<string, mixed> $props */
    private static function blockText(Database $database, string $kind, array $props, mixed $content, int $number): string
    {
        $text = self::inline($database, $content);
        $name = static fn(): string => '[' . (is_string($props['name'] ?? null) && $props['name'] !== '' ? $props['name'] : $kind) . ']';

        return match ($kind) {
            'heading' => str_repeat('#', max(1, min(6, is_int($props['level'] ?? null) ? $props['level'] : 1))) . ' ' . $text,
            'bulletListItem', 'toggleListItem' => '- ' . $text,
            'numberedListItem' => "{$number}. " . $text,
            'checkListItem' => (($props['checked'] ?? null) === true ? '[x] ' : '[ ] ') . $text,
            'quote' => '> ' . $text,
            'divider' => '---',
            'math' => '$$' . (is_string($props['latex'] ?? null) ? $props['latex'] : '') . '$$',
            'image', 'video', 'audio', 'file' => $name(),
            'linkToPage' => is_string($props['page'] ?? null) ? ($database->titles[$props['page']] ?? '') : '',
            'database' => is_string($props['database'] ?? null) ? '[' . ($database->titles[$props['database']] ?? '') . ']' : '',
            'toc', 'pageBreak' => '',
            default => $text,
        };
    }

    /** Inline content, or a table's, as plain text on one line. */
    private static function inline(Database $database, mixed $content): string
    {
        if (is_array($content) && isset($content['rows']) && is_array($content['rows'])) {
            $rows = [];
            foreach ($content['rows'] as $row) {
                $cells = is_array($row) && is_array($row['cells'] ?? null) ? $row['cells'] : [];
                $rows[] = implode(' | ', array_map(fn(mixed $cell): string => self::inline($database, is_array($cell) && isset($cell['content']) ? $cell['content'] : $cell), $cells));
            }

            return implode(' / ', $rows);
        }
        $text = '';
        foreach (is_array($content) ? $content : [] as $item) {
            if (!is_array($item)) {
                continue;
            }
            $props = is_array($item['props'] ?? null) ? $item['props'] : [];
            $text .= match ($item['type'] ?? null) {
                'text' => is_string($item['text'] ?? null) ? $item['text'] : '',
                'link' => self::inline($database, $item['content'] ?? null),
                'pageLink' => is_string($props['page'] ?? null) ? ($database->titles[$props['page']] ?? '') : '',
                'inlineMath' => is_string($props['latex'] ?? null) ? '$' . $props['latex'] . '$' : '',
                'dueDate' => is_string($props['date'] ?? null) && $props['date'] !== '' ? ' 📅 ' . $props['date'] : '',
                default => '',
            };
        }

        return (string) preg_replace('/\s*\R\s*/u', ' ', $text);
    }

    /**
     * The writes that turn the page's blocks into the lines: lines that stayed keep their blocks; between them,
     * changed lines rewrite the blocks of the lines most like them, lines that went delete theirs, and new ones are new
     * blocks after the block before them, nested as deep as they're indented (two spaces or a tab a level), at most
     * one level below it.
     *
     * @param list<Block>  $blocks
     * @param list<string> $text
     *
     * @return list<array{record: string, type: string, set: array<string, mixed>}>
     */
    private static function blockChanges(Database $database, Row $row, array $blocks, array $text): array
    {
        while ($text !== [] && trim($text[count($text) - 1]) === '') {
            array_pop($text);
        }
        $old = self::lines($database, $blocks);
        $oldText = array_map(static fn(array $line): string => rtrim($line['text']), $old);
        $newText = array_map(rtrim(...), $text);
        $siblings = [];
        $parents = [];
        foreach ($old as $line) {
            $siblings[$line['parent'] ?? ''][] = ['id' => $line['id'], 'position' => $line['position']];
            $parents[$line['id']] = $line['parent'];
        }
        $writes = [];
        $anchor = null;
        $insert = function (string $line) use (&$anchor, &$siblings, &$parents, &$writes, $row): void {
            // The block before, and its ancestors, the outermost first.
            $chain = [];
            for ($current = $anchor; $current !== null && !in_array($current, $chain, true); $current = $parents[$current] ?? null) {
                array_unshift($chain, $current);
            }
            $depth = self::depth($line);
            if ($anchor !== null && $depth >= count($chain)) {
                [$parent, $previous] = [$anchor, null];
            } else {
                $previous = $chain[$depth] ?? null;
                $parent = $previous === null ? null : ($parents[$previous] ?? null);
            }
            $list = $siblings[$parent ?? ''] ?? [];
            $index = $previous === null ? -1 : (int) array_search($previous, array_column($list, 'id'), true);
            $before = $index >= 0 ? $list[$index]['position'] : null;
            $after = $list[$index + 1]['position'] ?? null;
            $position = $before !== null && $after !== null && strcmp($before, $after) >= 0 ? Position::between($after, null) : Position::between($before, $after);
            $id = ServerWrites::newId();
            array_splice($list, $index + 1, 0, [['id' => $id, 'position' => $position]]);
            $siblings[$parent ?? ''] = $list;
            $parents[$id] = $parent;
            [$kind, $props, $content] = self::parseLine($line);
            $writes[] = ['record' => $id, 'type' => 'block', 'set' => [
                'page' => $row->id,
                'parent' => $parent,
                'position' => $position,
                'kind' => $kind,
                'props' => (object) $props,
                'content' => $content,
                'links' => [],
                'deleted' => false,
            ]];
            $anchor = $id;
        };
        [$i, $j] = [0, 0];
        foreach ([...self::matches($oldText, $newText), [count($oldText), count($newText)]] as [$matchedOld, $matchedNew]) {
            // Between lines that stayed: lines changed rewrite the blocks of the lines most like them, in order.
            $gapOld = array_slice($oldText, $i, $matchedOld - $i);
            $gapNew = array_slice($newText, $j, $matchedNew - $j);
            $pairs = [];
            foreach (self::alike($gapOld, $gapNew) as [$x, $y]) {
                $pairs[$y] = $x;
            }
            $next = 0;
            foreach ($gapNew as $y => $line) {
                if (!isset($pairs[$y])) {
                    $insert($line);
                    continue;
                }
                for (; $next < $pairs[$y]; $next++) {
                    $writes[] = ['record' => $old[$i + $next]['id'], 'type' => 'block', 'set' => ['deleted' => true]];
                }
                $writes[] = ['record' => $old[$i + $next]['id'], 'type' => 'block', 'set' => self::rewrite($old[$i + $next], $line)];
                $anchor = $old[$i + $next]['id'];
                $next++;
            }
            for (; $next < count($gapOld); $next++) {
                $writes[] = ['record' => $old[$i + $next]['id'], 'type' => 'block', 'set' => ['deleted' => true]];
            }
            if ($matchedOld < count($old)) {
                $anchor = $old[$matchedOld]['id'];
            }
            $i = $matchedOld + 1;
            $j = $matchedNew + 1;
        }

        return $writes;
    }

    /** How deep a line is indented: two spaces or a tab a level. */
    private static function depth(string $line): int
    {
        $indent = substr($line, 0, strspn($line, " \t"));

        return intdiv(substr_count($indent, ' '), 2) + substr_count($indent, "\t");
    }

    /**
     * Lines changed paired with the lines they were, in order, those most alike: at least half their text in common,
     * their markers left out.
     *
     * @param list<string> $a
     * @param list<string> $b
     *
     * @return list<array{int, int}>
     */
    private static function alike(array $a, array $b): array
    {
        $text = static function (string $line): string {
            $content = self::parseLine($line)[2];

            return mb_strtolower($content === [] ? '' : $content[0]['text']);
        };
        $similarity = static function (string $x, string $y): float {
            if ($x === $y) {
                return 1.0;
            }
            similar_text($x, $y, $percent);

            return $percent / 100;
        };
        $n = count($a);
        $m = count($b);
        $score = array_fill(0, $n + 1, array_fill(0, $m + 1, 0.0));
        $alike = [];
        for ($x = $n - 1; $x >= 0; $x--) {
            for ($y = $m - 1; $y >= 0; $y--) {
                $alike[$x][$y] = $similarity($text($a[$x]), $text($b[$y]));
                $paired = $alike[$x][$y] >= 0.5 ? $alike[$x][$y] + $score[$x + 1][$y + 1] : -1.0;
                $score[$x][$y] = max($score[$x + 1][$y], $score[$x][$y + 1], $paired);
            }
        }
        $pairs = [];
        for ($x = 0, $y = 0; $x < $n && $y < $m;) {
            if ($alike[$x][$y] >= 0.5 && $score[$x][$y] === $alike[$x][$y] + $score[$x + 1][$y + 1]) {
                $pairs[] = [$x++, $y++];
            } elseif ($score[$x + 1][$y] >= $score[$x][$y + 1]) {
                $x++;
            } else {
                $y++;
            }
        }

        return $pairs;
    }

    /**
     * The lines both have, in order (a longest common subsequence), as pairs of their indexes.
     *
     * @param list<string> $a
     * @param list<string> $b
     *
     * @return list<array{int, int}>
     */
    private static function matches(array $a, array $b): array
    {
        $n = count($a);
        $m = count($b);
        $lengths = array_fill(0, $n + 1, array_fill(0, $m + 1, 0));
        for ($x = $n - 1; $x >= 0; $x--) {
            for ($y = $m - 1; $y >= 0; $y--) {
                $lengths[$x][$y] = $a[$x] === $b[$y] ? $lengths[$x + 1][$y + 1] + 1 : max($lengths[$x + 1][$y], $lengths[$x][$y + 1]);
            }
        }
        $pairs = [];
        for ($x = 0, $y = 0; $x < $n && $y < $m;) {
            if ($a[$x] === $b[$y]) {
                $pairs[] = [$x++, $y++];
            } elseif ($lengths[$x + 1][$y] >= $lengths[$x][$y + 1]) {
                $x++;
            } else {
                $y++;
            }
        }

        return $pairs;
    }

    /**
     * A block's fields rewritten from its changed line: its kind as the line says, its props kept if it stays of its
     * kind, its content the line's plain text.
     *
     * @param Line $line
     *
     * @return array<string, mixed>
     */
    private static function rewrite(array $line, string $text): array
    {
        [$kind, $props, $content] = self::parseLine($text);
        $set = [
            'kind' => $kind,
            'props' => (object) ($kind === $line['kind'] ? array_merge($line['props'], $props) : $props),
            'content' => $content,
            'links' => [],
        ];
        if ($line['remindAt'] !== null) {
            $set['remindAt'] = null;
        }

        return $set;
    }

    /**
     * A line as a block: its kind, the props that kind takes from it, and its text as content.
     *
     * @return array{string, array<string, mixed>, list<array{type: string, text: string, styles: object}>}
     */
    private static function parseLine(string $line): array
    {
        $line = trim($line);
        $kind = 'paragraph';
        $props = [];
        if (preg_match('/^(#{1,3})\s+(.*)$/u', $line, $match) === 1) {
            [$kind, $props, $line] = ['heading', ['level' => strlen($match[1])], $match[2]];
        } elseif (preg_match('/^(?:[-*•]\s+)?\[([ xX✓])\]\s*(.*)$/u', $line, $match) === 1) {
            [$kind, $props, $line] = ['checkListItem', ['checked' => $match[1] !== ' '], $match[2]];
        } elseif (preg_match('/^[-*•]\s+(.*)$/u', $line, $match) === 1) {
            [$kind, $line] = ['bulletListItem', $match[1]];
        } elseif (preg_match('/^\d+[.)]\s+(.*)$/u', $line, $match) === 1) {
            [$kind, $line] = ['numberedListItem', $match[1]];
        } elseif (preg_match('/^>\s?(.*)$/u', $line, $match) === 1) {
            [$kind, $line] = ['quote', $match[1]];
        }

        return [$kind, $props, $line === '' ? [] : [['type' => 'text', 'text' => $line, 'styles' => new \stdClass()]]];
    }
}
