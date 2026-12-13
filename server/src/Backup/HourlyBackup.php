<?php

declare(strict_types=1);

namespace Sodeli\Backup;

use Sodeli\Account\TwoFactor;
use Sodeli\Paths;

/**
 * The server's backup the cron makes each hour, in var/backup/: the admin's backup (ServerBackup) as a folder rather
 * than a ZIP, without the files, which stay in var/files/ and which BackupDav serves from there. The cron's first call
 * in an hour, in PHP's time zone, starts it once the last one completed, and each call works on it in the time it has,
 * a page of rows at a time, since the webspace runs nothing long. A server without one yet starts one at once.
 *
 * It's written into next/, whose progress state.json holds, and replaces current/ once complete, so that current/ is
 * always a whole backup: sodeli-backup.json and tables/<table>.json, as the admin's ZIP holds them. Its tables are
 * written over a few minutes, not at one instant, as the admin's are; an update that migrates the database meanwhile
 * starts it over.
 */
final readonly class HourlyBackup
{
    public function __construct(
        private ServerBackup $backup,
        private Paths $paths,
        private TwoFactor $twoFactor,
    ) {}

    /**
     * Starts the hour's backup if it's due, and works on it until $deadline: "done" once it completed in this call,
     * "under-way" if it isn't yet, "none" if there was nothing to do, "busy" if another call is at it.
     */
    public function run(int $deadline, ?\DateTimeImmutable $now = null): string
    {
        $now ??= new \DateTimeImmutable();
        $folder = $this->paths->backup();
        if (!is_dir($folder) && !@mkdir($folder, 0o750, true) && !is_dir($folder)) {
            throw new \RuntimeException("Can't make {$folder}");
        }
        $lock = fopen($folder . '/lock', 'c');
        if ($lock === false) {
            throw new \RuntimeException("Can't open {$folder}/lock");
        }
        try {
            if (!flock($lock, LOCK_EX | LOCK_NB)) {
                return 'busy';
            }
            $state = $this->state();
            $hour = $now->format('Y-m-d H');
            if ($state === null || ($state['table'] === null && $state['hour'] !== $hour)) {
                $state = $this->start($hour, $now);
            } elseif ($state['table'] === null) {
                return 'none';
            }
            if ($state['migrations'] !== $this->backup->migrations()) {
                $state = $this->start($hour, $now);
            }

            return $this->carryOn($state, $deadline);
        } finally {
            flock($lock, LOCK_UN);
            fclose($lock);
        }
    }

    /** The complete backup's folder, or null before the first one completed. */
    public function current(): ?string
    {
        $current = $this->paths->backup() . '/current';

        return is_file($current . '/sodeli-backup.json') ? $current : null;
    }

    /**
     * @return array{hour: string, createdAt: string, migrations: list<string>, table: string|null, after: list<string>|null, offset: int, rows: int}
     */
    private function start(string $hour, \DateTimeImmutable $now): array
    {
        $this->twoFactor->seal();
        $next = $this->paths->backup() . '/next';
        self::remove($next);
        if (!@mkdir($next . '/tables', 0o750, true)) {
            throw new \RuntimeException("Can't make {$next}/tables");
        }
        $state = [
            'hour' => $hour,
            'createdAt' => $now->setTimezone(new \DateTimeZone('UTC'))->format('Y-m-d\TH:i:s.v\Z'),
            'migrations' => $this->backup->migrations(),
            'table' => array_key_first(ServerBackup::TABLES),
            'after' => null,
            'offset' => 0,
            'rows' => 0,
        ];
        $this->save($state);

        return $state;
    }

    /**
     * Writes a page of rows after another into the table's file, until the backup is complete or the time is up. The
     * state after each page names where the file ends, so that a call that stopped halfway writes no row twice.
     *
     * @param array{hour: string, createdAt: string, migrations: list<string>, table: string|null, after: list<string>|null, offset: int, rows: int} $state
     */
    private function carryOn(array $state, int $deadline): string
    {
        $tables = array_keys(ServerBackup::TABLES);
        $next = $this->paths->backup() . '/next';
        while (($table = $state['table']) !== null) {
            if (time() >= $deadline) {
                return 'under-way';
            }
            $file = "{$next}/tables/{$table}.json";
            $out = fopen($file, 'c');
            if ($out === false || !ftruncate($out, max(0, $state['offset'])) || fseek($out, $state['offset']) !== 0) {
                throw new \RuntimeException("Can't write {$file}");
            }
            $page = $this->backup->rows($table, $state['after']);
            $text = $state['offset'] === 0 ? '[' : '';
            foreach ($page['rows'] as $row) {
                $text .= ($state['rows'] > 0 ? ',' : '') . json_encode($row, JSON_THROW_ON_ERROR | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
                $state['rows']++;
            }
            if ($page['next'] === null) {
                $text .= ']';
            }
            if (fwrite($out, $text) !== strlen($text) || !fflush($out)) {
                throw new \RuntimeException("Can't write {$file}");
            }
            fclose($out);
            if ($page['next'] === null) {
                $position = (int) array_search($table, $tables, true);
                $state = ['table' => $tables[$position + 1] ?? null, 'after' => null, 'offset' => 0, 'rows' => 0] + $state;
            } else {
                $state = ['after' => $page['next'], 'offset' => $state['offset'] + strlen($text)] + $state;
            }
            $this->save($state);
        }
        $this->finish($state);

        return 'done';
    }

    /**
     * Writes the manifest, and puts the backup in place of the last one.
     *
     * @param array{hour: string, createdAt: string, migrations: list<string>, table: string|null, after: list<string>|null, offset: int, rows: int} $state
     */
    private function finish(array $state): void
    {
        $folder = $this->paths->backup();
        $manifest = [
            'format' => 'sodeli-backup',
            'version' => 1,
            'kind' => 'server',
            'createdAt' => $state['createdAt'],
            'migrations' => $state['migrations'],
            'tables' => array_keys(ServerBackup::TABLES),
        ];
        $json = json_encode($manifest, JSON_THROW_ON_ERROR | JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES);
        if (file_put_contents("{$folder}/next/sodeli-backup.json", $json) === false) {
            throw new \RuntimeException("Can't write {$folder}/next/sodeli-backup.json");
        }
        $old = "{$folder}/old";
        self::remove($old);
        if (is_dir("{$folder}/current") && !rename("{$folder}/current", $old)) {
            throw new \RuntimeException("Can't move {$folder}/current");
        }
        if (!rename("{$folder}/next", "{$folder}/current")) {
            throw new \RuntimeException("Can't move {$folder}/next");
        }
        self::remove($old);
    }

    /**
     * What state.json says of the backup under way, or of the last one (table null), or null for none or for a file
     * that isn't one, which starts a backup over: such as one of a server that backed up each night, by the day.
     *
     * @return array{hour: string, createdAt: string, migrations: list<string>, table: string|null, after: list<string>|null, offset: int, rows: int}|null
     */
    private function state(): ?array
    {
        $text = @file_get_contents($this->paths->backup() . '/state.json');
        $state = $text === false ? null : json_decode($text, true);
        if (!is_array($state) || !is_string($state['hour'] ?? null) || !is_string($state['createdAt'] ?? null)
            || !is_array($state['migrations'] ?? null) || !array_is_list($state['migrations'])
            || array_filter($state['migrations'], is_string(...)) !== $state['migrations']
            || !(($state['table'] ?? null) === null || (is_string($state['table']) && isset(ServerBackup::TABLES[$state['table']])))
            || !(($state['after'] ?? null) === null || (is_array($state['after']) && array_is_list($state['after']) && array_filter($state['after'], is_string(...)) === $state['after']))
            || !is_int($state['offset'] ?? null) || $state['offset'] < 0 || !is_int($state['rows'] ?? null)) {
            return null;
        }
        if ($state['table'] !== null && !is_dir($this->paths->backup() . '/next')) {
            return null;
        }
        /** @var array{hour: string, createdAt: string, migrations: list<string>, table: string|null, after: list<string>|null, offset: int, rows: int} $state */
        return $state;
    }

    /** @param array{hour: string, createdAt: string, migrations: list<string>, table: string|null, after: list<string>|null, offset: int, rows: int} $state */
    private function save(array $state): void
    {
        $file = $this->paths->backup() . '/state.json';
        $temporary = $file . '.' . bin2hex(random_bytes(4));
        if (file_put_contents($temporary, json_encode($state, JSON_THROW_ON_ERROR | JSON_UNESCAPED_SLASHES)) === false || !rename($temporary, $file)) {
            @unlink($temporary);

            throw new \RuntimeException("Can't write {$file}");
        }
    }

    /** Deletes a folder and what's in it, if it's there. */
    private static function remove(string $folder): void
    {
        if (!is_dir($folder)) {
            return;
        }
        $files = new \RecursiveIteratorIterator(
            new \RecursiveDirectoryIterator($folder, \FilesystemIterator::SKIP_DOTS),
            \RecursiveIteratorIterator::CHILD_FIRST,
        );
        foreach ($files as $file) {
            assert($file instanceof \SplFileInfo);
            $file->isDir() && !$file->isLink() ? rmdir($file->getPathname()) : unlink($file->getPathname());
        }
        rmdir($folder);
    }
}
