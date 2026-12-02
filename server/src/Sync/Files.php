<?php

declare(strict_types=1);

namespace Sodeli\Sync;

use Psr\Http\Message\StreamInterface;
use Sodeli\Paths;

/**
 * Files in pages: their contents in var/files/<space>/<id>, outside the document root, and what's known of them in
 * the files table. A device uploads a file once it's online, with an id it made; the server takes each id once,
 * however often it's sent, and never changes a file's contents after.
 */
final readonly class Files
{
    public const string ID = '/^[A-Za-z0-9_-]{22}$/';

    /** A MIME type as the device names it, without parameters. Anything else is stored as octet-stream. */
    public const string TYPE = '/^[a-z0-9][a-z0-9!#$&^_.+-]{0,62}\/[a-z0-9][a-z0-9!#$&^_.+-]{0,62}$/';

    public const string OCTET_STREAM = 'application/octet-stream';

    public function __construct(
        private \PDO $pdo,
        private Paths $paths,
    ) {}

    /**
     * Stores a file the space doesn't have yet: its contents go into a temporary file first, which becomes the file
     * once complete, so that no one sees half of it.
     *
     * @return bool|null whether it was new; null when it's more than $maxBytes, and nothing was stored
     */
    public function store(string $spaceId, string $id, string $name, string $type, StreamInterface $body, int $maxBytes, int $userId, int $deviceId): ?bool
    {
        $maxBytes = max(0, $maxBytes);
        if ($this->find($spaceId, $id) !== null) {
            return false;
        }
        $folder = $this->paths->files() . '/' . $spaceId;
        if (!is_dir($folder) && !@mkdir($folder, 0o750, true) && !is_dir($folder)) {
            throw new \RuntimeException("Can't make {$folder}");
        }
        $temporary = $folder . '/.' . $id . '.' . bin2hex(random_bytes(6));
        $out = fopen($temporary, 'xb');
        if ($out === false) {
            throw new \RuntimeException("Can't write {$temporary}");
        }
        $size = 0;
        try {
            while (!$body->eof()) {
                $chunk = $body->read(1 << 16);
                $size += strlen($chunk);
                if ($size > $maxBytes) {
                    return null;
                }
                if (fwrite($out, $chunk) !== strlen($chunk)) {
                    throw new \RuntimeException("Can't write {$temporary}");
                }
            }
        } finally {
            fclose($out);
            if ($size > $maxBytes) {
                unlink($temporary);
            }
        }
        if (!rename($temporary, $this->path($spaceId, $id))) {
            unlink($temporary);

            throw new \RuntimeException("Can't store the file {$id}");
        }
        $insert = $this->pdo->prepare(
            'INSERT IGNORE INTO files (space_id, id, name, type, size, user_id, device_id, device_name, created_at)'
            . ' VALUES (?, ?, ?, ?, ?, ?, ?, (SELECT name FROM devices WHERE id = ?), UTC_TIMESTAMP())',
        );
        $insert->execute([$spaceId, $id, $name, $type, $size, $userId, $deviceId, $deviceId]);

        return $insert->rowCount() === 1;
    }

    /**
     * Replaces a file the space has with new contents, name and type, as its owner's device rewrites it encrypted or
     * in plaintext. Its id, who uploaded it and when stay.
     *
     * @return bool|null whether the space has it; null when the new contents are more than $maxBytes, which leaves it
     *                   as it was
     */
    public function replace(string $spaceId, string $id, string $name, string $type, StreamInterface $body, int $maxBytes): ?bool
    {
        if ($this->find($spaceId, $id) === null) {
            return false;
        }
        $folder = $this->paths->files() . '/' . $spaceId;
        $temporary = $folder . '/.' . $id . '.' . bin2hex(random_bytes(6));
        $out = fopen($temporary, 'xb');
        if ($out === false) {
            throw new \RuntimeException("Can't write {$temporary}");
        }
        $size = 0;
        try {
            while (!$body->eof()) {
                $chunk = $body->read(1 << 16);
                $size += strlen($chunk);
                if ($size > $maxBytes) {
                    return null;
                }
                if (fwrite($out, $chunk) !== strlen($chunk)) {
                    throw new \RuntimeException("Can't write {$temporary}");
                }
            }
        } finally {
            fclose($out);
            if ($size > $maxBytes) {
                unlink($temporary);
            }
        }
        if (!rename($temporary, $this->path($spaceId, $id))) {
            unlink($temporary);

            throw new \RuntimeException("Can't store the file {$id}");
        }
        $this->pdo
            ->prepare('UPDATE files SET name = ?, type = ?, size = ? WHERE space_id = ? AND id = ?')
            ->execute([$name, $type, $size, $spaceId, $id]);

        return true;
    }

    /**
     * The space's files, by id after `$after`, at most `$limit`, those in the trash too: what a rewrite goes through.
     *
     * @return list<array{id: string, name: string, type: string, size: int}>
     */
    public function listForSpace(string $spaceId, string $after, int $limit): array
    {
        $statement = $this->pdo->prepare('SELECT id, name, type, size FROM files WHERE space_id = ? AND id > ? ORDER BY id LIMIT ' . $limit);
        $statement->execute([$spaceId, $after]);
        $files = [];
        foreach ($statement->fetchAll(\PDO::FETCH_ASSOC) as $row) {
            assert(is_array($row) && is_string($row['id']) && is_string($row['name']) && is_string($row['type']) && is_numeric($row['size']));
            $files[] = ['id' => $row['id'], 'name' => $row['name'], 'type' => $row['type'], 'size' => (int) $row['size']];
        }

        return $files;
    }

    /**
     * Writes a file's contents as they are, for a restore of the server, whose files table comes with its rows.
     */
    public function restore(string $spaceId, string $id, StreamInterface $body): void
    {
        $folder = $this->paths->files() . '/' . $spaceId;
        if (!is_dir($folder) && !@mkdir($folder, 0o750, true) && !is_dir($folder)) {
            throw new \RuntimeException("Can't make {$folder}");
        }
        $temporary = $folder . '/.' . $id . '.' . bin2hex(random_bytes(6));
        $out = fopen($temporary, 'xb');
        if ($out === false) {
            throw new \RuntimeException("Can't write {$temporary}");
        }
        try {
            while (!$body->eof()) {
                $chunk = $body->read(1 << 16);
                if (fwrite($out, $chunk) !== strlen($chunk)) {
                    throw new \RuntimeException("Can't write {$temporary}");
                }
            }
        } finally {
            fclose($out);
        }
        if (!rename($temporary, $this->path($spaceId, $id))) {
            unlink($temporary);

            throw new \RuntimeException("Can't store the file {$id}");
        }
    }

    /**
     * What's known of a file, or null if the space has none by that id.
     *
     * @return array{id: string, name: string, type: string, size: int}|null
     */
    public function find(string $spaceId, string $id): ?array
    {
        $statement = $this->pdo->prepare('SELECT id, name, type, size FROM files WHERE space_id = ? AND id = ?');
        $statement->execute([$spaceId, $id]);
        $row = $statement->fetch(\PDO::FETCH_ASSOC);
        if (!is_array($row)) {
            return null;
        }
        assert(is_string($row['id']) && is_string($row['name']) && is_string($row['type']) && is_numeric($row['size']));

        return ['id' => $row['id'], 'name' => $row['name'], 'type' => $row['type'], 'size' => (int) $row['size']];
    }

    /** How much the files an account uploaded take, in bytes. */
    public function accountBytes(int $userId): int
    {
        $statement = $this->pdo->prepare('SELECT COALESCE(SUM(size), 0) FROM files WHERE user_id = ?');
        $statement->execute([$userId]);

        return (int) $statement->fetchColumn();
    }

    /** How much every file on the server takes, in bytes. */
    public function serverBytes(): int
    {
        $statement = $this->pdo->prepare('SELECT COALESCE(SUM(size), 0) FROM files');
        $statement->execute();

        return (int) $statement->fetchColumn();
    }

    /** Where a file's contents are. */
    public function path(string $spaceId, string $id): string
    {
        return $this->paths->files() . '/' . $spaceId . '/' . $id;
    }
}
