<?php

declare(strict_types=1);

namespace Sodeli\Backup;

use Sodeli\Paths;
use Sodeli\Sync\Files;
use Sodeli\Sync\Spaces;

/**
 * The hourly backup as WebDAV shows it, read-only, at /backup/, laid out as the admin's ZIP is: sodeli-backup.json and
 * tables/<table>.json from the last complete backup (HourlyBackup), files/<space>/<id> from var/files/ as they
 * are now, and secret-key, the key the tables' second-factor secrets are sealed with (Account\SecretKey). A sync tool that copies it into a folder makes that folder the backup; zipped, it restores as the ZIP does.
 * Files are never copied, so a file comes over once.
 */
final readonly class BackupDav
{
    public const string ROOT = '/backup/';

    public function __construct(
        private HourlyBackup $backup,
        private Paths $paths,
    ) {}

    /**
     * What a path under ROOT is: a folder, or a file with its contents' path on disk; null for nothing.
     *
     * @return array{href: string, name: string, file: string|null}|null
     */
    public function find(string $path): ?array
    {
        if (!str_starts_with($path . '/', self::ROOT)) {
            return null;
        }
        $segments = array_values(array_filter(explode('/', rawurldecode(substr($path, strlen(self::ROOT)))), static fn(string $segment): bool => $segment !== ''));
        $current = $this->backup->current();

        return match (true) {
            $segments === [] => self::folder(self::ROOT, ''),
            $segments === ['sodeli-backup.json'] && $current !== null => self::file(self::ROOT . 'sodeli-backup.json', $current . '/sodeli-backup.json'),
            $segments === ['tables'] && $current !== null => self::folder(self::ROOT . 'tables/', 'tables'),
            count($segments) === 2 && $segments[0] === 'tables' && $current !== null
                && preg_match('/^([a-z_]+)\.json$/', $segments[1], $match) === 1 && isset(ServerBackup::TABLES[$match[1]])
                && is_file("{$current}/tables/{$segments[1]}") => self::file(self::ROOT . "tables/{$segments[1]}", "{$current}/tables/{$segments[1]}"),
            $segments === ['secret-key'] && is_file($this->paths->secretKey()) => self::file(self::ROOT . 'secret-key', $this->paths->secretKey()),
            $segments === ['files'] => self::folder(self::ROOT . 'files/', 'files'),
            count($segments) === 2 && $segments[0] === 'files' && preg_match(Spaces::ID, $segments[1]) === 1
                && is_dir($this->paths->files() . "/{$segments[1]}") => self::folder(self::ROOT . "files/{$segments[1]}/", $segments[1]),
            count($segments) === 3 && $segments[0] === 'files' && preg_match(Spaces::ID, $segments[1]) === 1
                && preg_match(Files::ID, $segments[2]) === 1 && is_file($this->paths->files() . "/{$segments[1]}/{$segments[2]}")
                => self::file(self::ROOT . "files/{$segments[1]}/{$segments[2]}", $this->paths->files() . "/{$segments[1]}/{$segments[2]}"),
            default => null,
        };
    }

    /**
     * What's in a folder find() answered.
     *
     * @param array{href: string, name: string, file: string|null} $folder
     *
     * @return list<array{href: string, name: string, file: string|null}>
     */
    public function children(array $folder): array
    {
        $current = $this->backup->current();
        $names = match (true) {
            $folder['href'] === self::ROOT => $current === null ? ['files/', 'secret-key'] : ['sodeli-backup.json', 'tables/', 'files/', 'secret-key'],
            $folder['href'] === self::ROOT . 'tables/' => array_map(static fn(string $table): string => "{$table}.json", array_keys(ServerBackup::TABLES)),
            $folder['href'] === self::ROOT . 'files/' => array_map(static fn(string $space): string => "{$space}/", self::names($this->paths->files(), Spaces::ID)),
            default => self::names($this->paths->files() . '/' . $folder['name'], Files::ID),
        };
        $children = [];
        foreach ($names as $name) {
            $child = $this->find($folder['href'] . $name);
            if ($child !== null) {
                $children[] = $child;
            }
        }

        return $children;
    }

    /**
     * A resource's WebDAV properties.
     *
     * @param array{href: string, name: string, file: string|null} $resource
     *
     * @return array<string, string|list<array{0: string}>|null>
     */
    public static function properties(array $resource): array
    {
        if ($resource['file'] === null) {
            return ['{DAV:}resourcetype' => [['{DAV:}collection']], '{DAV:}displayname' => $resource['name']];
        }
        $stat = @stat($resource['file']);
        $size = $stat === false ? 0 : $stat['size'];
        $modified = $stat === false ? 0 : $stat['mtime'];

        return [
            '{DAV:}resourcetype' => null,
            '{DAV:}displayname' => $resource['name'],
            '{DAV:}getcontentlength' => (string) $size,
            '{DAV:}getcontenttype' => self::type($resource),
            '{DAV:}getlastmodified' => gmdate('D, d M Y H:i:s \G\M\T', $modified),
            '{DAV:}getetag' => self::etag($size, $modified),
        ];
    }

    /** @param array{href: string, name: string, file: string|null} $resource */
    public static function type(array $resource): string
    {
        return str_ends_with($resource['name'], '.json') ? 'application/json' : Files::OCTET_STREAM;
    }

    public static function etag(int $size, int $modified): string
    {
        return '"' . dechex($size) . '-' . dechex($modified) . '"';
    }

    /** @return array{href: string, name: string, file: null} */
    private static function folder(string $href, string $name): array
    {
        return ['href' => $href, 'name' => $name, 'file' => null];
    }

    /** @return array{href: string, name: string, file: string} */
    private static function file(string $href, string $file): array
    {
        return ['href' => $href, 'name' => basename($href), 'file' => $file];
    }

    /**
     * The names in a folder that match a pattern, sorted: temporary files, whose names start with a dot, never do.
     *
     * @return list<string>
     */
    private static function names(string $folder, string $pattern): array
    {
        $names = is_dir($folder) ? scandir($folder) : false;
        $names = array_values(array_filter($names === false ? [] : $names, static fn(string $name): bool => preg_match($pattern, $name) === 1));
        sort($names);

        return $names;
    }
}
