<?php

declare(strict_types=1);

namespace Sodeli\Backup;

/**
 * The admin's backup of the whole server: its tables, row by row, which the app fetches in pages and writes into a
 * ZIP with the files' contents, and which a restore puts back into an empty server of the same schema, in the same
 * order. Nothing on the server runs long: the app does the work, a page at a time.
 *
 * What's passing isn't kept: failed attempts, login tickets, passkey challenges, handoff codes and links' unlocks.
 */
final readonly class ServerBackup
{
    /** The tables, in an order in which each refers only to those before it, with their primary keys. */
    public const array TABLES = [
        'users' => ['id'],
        'devices' => ['id'],
        'recovery_codes' => ['id'],
        'passkeys' => ['id'],
        'invitations' => ['id'],
        'spaces' => ['id'],
        'space_members' => ['space_id', 'user_id'],
        'changes' => ['seq'],
        'records' => ['space_id', 'id'],
        'reminders' => ['space_id', 'record_id'],
        'versions' => ['space_id', 'id'],
        'files' => ['space_id', 'id'],
        'share_links' => ['id'],
    ];

    /** At most this many rows a page, and fewer past PAGE_BYTES. */
    public const int PAGE = 500;
    public const int PAGE_BYTES = 4_000_000;

    public function __construct(private \PDO $pdo) {}

    /** @return list<string> the migrations the schema has had, which a restore's server must have had too */
    public function migrations(): array
    {
        $statement = $this->pdo->query('SELECT version FROM schema_migrations ORDER BY version');
        $versions = [];
        foreach ($statement === false ? [] : $statement->fetchAll(\PDO::FETCH_COLUMN) as $version) {
            assert(is_string($version));
            $versions[] = $version;
        }

        return $versions;
    }

    /**
     * A table's rows after the primary key `$after` (null from the start), in its order: `next` is the key to go on
     * after, null after the last page. Values come as the database gives them: strings and nulls.
     *
     * @param list<string>|null $after
     *
     * @return array{rows: list<array<string, string|null>>, next: list<string>|null}
     */
    public function rows(string $table, ?array $after): array
    {
        $key = self::TABLES[$table] ?? throw new \InvalidArgumentException("No table {$table}");
        $columns = implode(', ', $key);
        $where = $after === null ? '' : "WHERE ({$columns}) > (" . implode(', ', array_fill(0, count($key), '?')) . ')';
        $statement = $this->pdo->prepare("SELECT * FROM {$table} {$where} ORDER BY {$columns} LIMIT " . (self::PAGE + 1));
        $statement->execute($after ?? []);
        $rows = [];
        $bytes = 0;
        $next = null;
        foreach ($statement->fetchAll(\PDO::FETCH_ASSOC) as $row) {
            assert(is_array($row));
            if (count($rows) === self::PAGE || $bytes > self::PAGE_BYTES) {
                $last = $rows[count($rows) - 1];
                $next = array_map(static fn(string $column): string => (string) $last[$column], $key);
                break;
            }
            $values = [];
            foreach ($row as $column => $value) {
                $values[(string) $column] = $value === null ? null : (is_scalar($value) ? (string) $value : throw new \UnexpectedValueException("{$table}.{$column}"));
                $bytes += strlen((string) $value);
            }
            $rows[] = $values;
        }

        return ['rows' => $rows, 'next' => $next];
    }

    /**
     * Puts rows back into a table, as rows() gave them. Their columns must be the table's.
     *
     * @param list<array<string, mixed>> $rows
     *
     * @return bool false when a row names a column the table doesn't have, or holds something else than strings,
     *              numbers and nulls
     */
    public function insert(string $table, array $rows): bool
    {
        if (!isset(self::TABLES[$table])) {
            return false;
        }
        $known = $this->columns($table);
        foreach ($rows as $row) {
            $columns = array_keys($row);
            foreach ($row as $column => $value) {
                if (!in_array($column, $known, true) || !($value === null || is_string($value) || is_int($value) || is_float($value))) {
                    return false;
                }
            }
            $this->pdo
                ->prepare("INSERT INTO {$table} (" . implode(', ', $columns) . ') VALUES (' . implode(', ', array_fill(0, count($columns), '?')) . ')')
                ->execute(array_values($row));
        }

        return true;
    }

    /** Empties every table of the backup, the last first: a restore that starts over. */
    public function clear(): void
    {
        foreach (array_reverse(array_keys(self::TABLES)) as $table) {
            $this->pdo->exec("DELETE FROM {$table}");
        }
    }

    /** @return list<string> */
    private function columns(string $table): array
    {
        $statement = $this->pdo->query("SHOW COLUMNS FROM {$table}");
        $columns = [];
        foreach ($statement === false ? [] : $statement->fetchAll(\PDO::FETCH_ASSOC) as $column) {
            assert(is_array($column) && is_string($column['Field']));
            $columns[] = $column['Field'];
        }

        return $columns;
    }
}
