<?php

declare(strict_types=1);

namespace Sodeli\Update;

use Sodeli\Paths;

/**
 * What the updater did, a JSON line each, in var/update/log.jsonl, for the admin's settings: when, how it went, what
 * happened ("checked", "available", "installed", "failed", "rolled-back", "fell-back" from public/index.php …), for
 * which version, and a detail. It keeps the last KEEP entries.
 */
final readonly class UpdateLog
{
    public const int KEEP = 50;

    public function __construct(private Paths $paths) {}

    /** @param 'info'|'error' $level */
    public function add(string $level, string $event, string $version = '', string $detail = ''): void
    {
        $file = $this->file();
        if (!is_dir(dirname($file))) {
            @mkdir(dirname($file), 0o770, true);
        }
        $entries = $this->read();
        $entries[] = ['at' => gmdate('Y-m-d\TH:i:s\Z'), 'level' => $level, 'event' => $event, 'version' => $version, 'detail' => $detail];
        $lines = array_map(static fn(array $entry): string => json_encode($entry, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE) . "\n", array_slice($entries, -self::KEEP));
        file_put_contents($file, implode('', $lines), LOCK_EX);
    }

    /** @return list<array{at: string, level: string, event: string, version: string, detail: string}> newest first */
    public function recent(): array
    {
        return array_reverse(array_slice($this->read(), -self::KEEP));
    }

    /** @return list<array{at: string, level: string, event: string, version: string, detail: string}> */
    private function read(): array
    {
        $file = $this->file();
        $entries = [];
        foreach (is_file($file) ? (file($file, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES) ?: []) : [] as $line) {
            $entry = json_decode($line, true);
            if (is_array($entry) && is_string($entry['at'] ?? null) && is_string($entry['event'] ?? null)) {
                $entries[] = [
                    'at' => $entry['at'],
                    'level' => ($entry['level'] ?? '') === 'error' ? 'error' : 'info',
                    'event' => $entry['event'],
                    'version' => is_string($entry['version'] ?? null) ? $entry['version'] : '',
                    'detail' => is_string($entry['detail'] ?? null) ? $entry['detail'] : '',
                ];
            }
        }

        return $entries;
    }

    private function file(): string
    {
        return $this->paths->updates() . '/log.jsonl';
    }
}
