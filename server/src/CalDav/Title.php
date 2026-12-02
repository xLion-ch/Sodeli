<?php

declare(strict_types=1);

namespace Sodeli\CalDav;

/**
 * A calendar's events' titles, made from a template of text and property tokens, and read back when an event's title
 * is edited in a calendar app: app/src/database/calendarTitle.ts's, tested on the same cases
 * (tests/fixtures/calendar-titles.json).
 *
 * A token shows a checkbox as "x" when ticked and as nothing when not, a select as its option's name, and a text, a
 * link or the row's name as it is. Read back, "x", "X" and "✓" are ticked and nothing unticked, a select takes the
 * longest option's name that matches (in any case), and the one free-text token takes the rest. Spaces count as any
 * number of spaces. A title that doesn't fit the template, with an option that doesn't exist, say, goes into the row's
 * name whole, and its cells stay as they are.
 *
 * A template is a list of strings and ['column' => key] arrays, "title" for the row's name; properties are
 * ['id' => …, 'type' => …, 'options' => [['id' => …, 'name' => …]]].
 *
 * @phpstan-type Part string|array{column: string}
 * @phpstan-type TitleProperty array{id: string, type: string, options: list<array{id: string, name: string}>}
 * @phpstan-type Token array{kind: 'title'}|array{kind: 'text'|'select'|'checkbox', property: TitleProperty}
 */
final class Title
{
    public const string TITLE_KEY = 'title';

    private const array FREE_TEXT_TYPES = ['text', 'url'];
    private const array CHECKED = ['x', '✓'];
    private const string SPACE = '[ \t\n\r]';
    /** Not followed by a letter or a digit: "x" isn't "xylophone"'s start, and "In" isn't "Infinite"'s. */
    private const string WORD_END = '(?![\p{L}\p{N}])';

    /**
     * An event's title: the template with the row's name and cells in it, its spaces collapsed.
     *
     * @param list<Part>           $template
     * @param array<string, mixed> $cells      by property id
     * @param list<TitleProperty>       $properties
     */
    public static function render(array $template, string $title, array $cells, array $properties): string
    {
        $text = '';
        foreach (self::parts($template) as $part) {
            if (is_string($part)) {
                $text .= $part;
                continue;
            }
            $token = self::token($part, $properties);
            if ($token === null) {
                continue;
            }
            if ($token['kind'] === 'title') {
                $text .= $title;
                continue;
            }
            $value = $cells[$token['property']['id']] ?? null;
            $text .= match ($token['kind']) {
                'checkbox' => $value === true ? 'x' : '',
                'select' => self::optionName($token['property'], $value),
                'text' => is_string($value) ? $value : '',
            };
        }

        return self::collapse($text);
    }

    /**
     * A row's name and cells as an event's title gives them: the name (absent when the template doesn't show it,
     * unless the title doesn't fit) and the cells of the template's tokens.
     *
     * @param list<Part>     $template
     * @param list<TitleProperty> $properties
     *
     * @return array{title?: string, cells: array<string, mixed>}
     */
    public static function parse(array $template, string $summary, array $properties): array
    {
        $groups = [];
        $source = '^' . self::SPACE . '*';
        foreach (self::parts($template) as $part) {
            if (is_string($part)) {
                $source .= self::literal($part);
                continue;
            }
            $token = self::token($part, $properties);
            if ($token === null) {
                continue;
            }
            $groups[] = $token;
            if ($token['kind'] === 'title' || $token['kind'] === 'text') {
                $source .= '([\s\S]*?)';
                continue;
            }
            $names = $token['kind'] === 'checkbox' ? self::CHECKED : self::optionNames($token['property']);
            $choices = implode('|', array_map(
                static fn(string $name): string => implode(self::SPACE . '+', array_map(self::escape(...), explode(' ', $name))),
                $names,
            ));
            $source .= $names === [] ? '()' : '(?:(' . $choices . ')' . self::WORD_END . ')?';
        }
        $source .= self::SPACE . '*$';
        if (preg_match('~' . $source . '~iuD', $summary, $match) !== 1) {
            return ['title' => self::collapse($summary), 'cells' => []];
        }
        $parsed = ['cells' => []];
        foreach ($groups as $index => $token) {
            $found = $match[$index + 1] ?? '';
            if ($token['kind'] === 'title') {
                $parsed['title'] = self::collapse($found);
            } elseif ($token['kind'] === 'text') {
                $parsed['cells'][$token['property']['id']] = self::collapse($found);
            } elseif ($token['kind'] === 'checkbox') {
                $parsed['cells'][$token['property']['id']] = $found !== '';
            } else {
                $parsed['cells'][$token['property']['id']] = $found === '' ? null : self::optionId($token['property'], $found);
            }
        }

        return $parsed;
    }

    /**
     * @param list<Part> $template
     *
     * @return list<Part> the template, or the row's name alone when it's empty
     */
    private static function parts(array $template): array
    {
        return $template === [] ? [['column' => self::TITLE_KEY]] : $template;
    }

    /**
     * @param array{column: string} $part
     * @param list<TitleProperty>        $properties
     *
     * @return Token|null
     */
    private static function token(array $part, array $properties): ?array
    {
        if ($part['column'] === self::TITLE_KEY) {
            return ['kind' => 'title'];
        }
        foreach ($properties as $property) {
            if ($property['id'] !== $part['column']) {
                continue;
            }
            if (in_array($property['type'], self::FREE_TEXT_TYPES, true)) {
                return ['kind' => 'text', 'property' => $property];
            }

            return match ($property['type']) {
                'select' => ['kind' => 'select', 'property' => $property],
                'checkbox' => ['kind' => 'checkbox', 'property' => $property],
                default => null,
            };
        }

        return null;
    }

    /** @param TitleProperty $property */
    private static function optionName(array $property, mixed $value): string
    {
        foreach ($property['options'] as $option) {
            if ($option['id'] === $value) {
                return $option['name'];
            }
        }

        return '';
    }

    /** @param TitleProperty $property */
    private static function optionId(array $property, string $found): ?string
    {
        $wanted = mb_strtolower(self::collapse($found));
        foreach ($property['options'] as $option) {
            if (mb_strtolower(self::collapse($option['name'])) === $wanted) {
                return $option['id'];
            }
        }

        return null;
    }

    /**
     * @param TitleProperty $property
     *
     * @return list<string> the options' names, longest first, so that the longest that matches wins
     */
    private static function optionNames(array $property): array
    {
        $names = array_values(array_filter(
            array_map(static fn(array $option): string => self::collapse($option['name']), $property['options']),
            static fn(string $name): bool => $name !== '',
        ));
        usort($names, static fn(string $a, string $b): int => mb_strlen($b) <=> mb_strlen($a));

        return $names;
    }

    /** Text in the template, any run of spaces in it standing for any number of them. */
    private static function literal(string $text): string
    {
        $pieces = preg_split('/[ \t\n\r]+/', $text);

        return implode(self::SPACE . '*', array_map(self::escape(...), $pieces === false ? [$text] : $pieces));
    }

    private static function escape(string $text): string
    {
        return preg_quote($text, '~');
    }

    private static function collapse(string $text): string
    {
        return trim((string) preg_replace('/[ \t\n\r]+/', ' ', $text), ' ');
    }
}
