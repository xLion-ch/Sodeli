<?php

declare(strict_types=1);

namespace Sodeli\CalDav;

/**
 * iCalendar (RFC 5545), as much as events need: lines unfolded and folded, properties with their parameters, text
 * escaped and unescaped, components nested.
 *
 * @phpstan-type ICalProperty array{name: string, params: array<string, string>, value: string}
 * @phpstan-type Component array{name: string, properties: list<ICalProperty>, components: list<mixed>}
 */
final class ICalendar
{
    /**
     * The text's outermost component, VCALENDAR as a rule; null if it isn't iCalendar.
     *
     * @return Component|null
     */
    public static function parse(string $text): ?array
    {
        $text = (string) preg_replace("/\r?\n[ \t]/", '', str_replace("\r\n", "\n", $text));
        /** @var list<Component> $stack */
        $stack = [];
        $root = null;
        foreach (explode("\n", $text) as $line) {
            if (trim($line) === '') {
                continue;
            }
            $property = self::property($line);
            if ($property === null) {
                return null;
            }
            if ($property['name'] === 'BEGIN') {
                $stack[] = ['name' => strtoupper($property['value']), 'properties' => [], 'components' => []];
            } elseif ($property['name'] === 'END') {
                $done = array_pop($stack);
                if ($done === null || $done['name'] !== strtoupper($property['value'])) {
                    return null;
                }
                $parent = array_pop($stack);
                if ($parent === null) {
                    $root ??= $done;
                } else {
                    $parent['components'][] = $done;
                    $stack[] = $parent;
                }
            } else {
                $parent = array_pop($stack);
                if ($parent !== null) {
                    $parent['properties'][] = $property;
                    $stack[] = $parent;
                }
            }
        }

        return $stack === [] ? $root : null;
    }

    /**
     * The components of a name within one, at any depth.
     *
     * @param Component $component
     *
     * @return list<Component>
     */
    public static function components(array $component, string $name): array
    {
        $found = [];
        foreach ($component['components'] as $child) {
            /** @var Component $child */
            if ($child['name'] === $name) {
                $found[] = $child;
            }
            array_push($found, ...self::components($child, $name));
        }

        return $found;
    }

    /**
     * A component's first property of a name.
     *
     * @param Component $component
     *
     * @return ICalProperty|null
     */
    public static function first(array $component, string $name): ?array
    {
        foreach ($component['properties'] as $property) {
            if ($property['name'] === $name) {
                return $property;
            }
        }

        return null;
    }

    /**
     * A content line, folded at 75 octets without splitting a character.
     *
     * @param array<string, string> $params
     */
    public static function line(string $name, string $value, array $params = []): string
    {
        $line = $name;
        foreach ($params as $param => $paramValue) {
            $line .= ';' . $param . '=' . (preg_match('/[;:,]/', $paramValue) === 1 ? '"' . $paramValue . '"' : $paramValue);
        }
        $line .= ':' . $value;
        $folded = '';
        $width = 0;
        foreach (mb_str_split($line) as $character) {
            $bytes = strlen($character);
            if ($width + $bytes > 75) {
                $folded .= "\r\n ";
                $width = 1;
            }
            $folded .= $character;
            $width += $bytes;
        }

        return $folded . "\r\n";
    }

    /** Text as a TEXT value: backslashes, semicolons, commas and line breaks escaped. */
    public static function escape(string $text): string
    {
        return str_replace(["\\", ';', ',', "\r\n", "\n", "\r"], ["\\\\", '\;', '\,', '\n', '\n', '\n'], $text);
    }

    public static function unescape(string $value): string
    {
        return (string) preg_replace_callback(
            '/\\\\([\\\;,nN])/',
            static fn(array $match): string => match ($match[1]) {
                'n', 'N' => "\n",
                default => $match[1],
            },
            $value,
        );
    }

    /** @return ICalProperty|null */
    private static function property(string $line): ?array
    {
        if (preg_match('/^([A-Za-z0-9-]+)((?:;[A-Za-z0-9-]+=(?:"[^"]*"|[^";:]*)(?:,(?:"[^"]*"|[^";:,]*))*)*):(.*)$/s', $line, $match) !== 1) {
            return null;
        }
        $params = [];
        preg_match_all('/;([A-Za-z0-9-]+)=((?:"[^"]*"|[^";:]*)(?:,(?:"[^"]*"|[^";:,]*))*)/', $match[2], $found, PREG_SET_ORDER);
        foreach ($found as $param) {
            $params[strtoupper($param[1])] = trim($param[2], '"');
        }

        return ['name' => strtoupper($match[1]), 'params' => $params, 'value' => $match[3]];
    }
}
