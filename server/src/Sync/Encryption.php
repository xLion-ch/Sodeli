<?php

declare(strict_types=1);

namespace Sodeli\Sync;

use Sodeli\Account\Encryption as AccountEncryption;

/**
 * What an encrypted space takes: records whose fields are sealed by the device, but for those the
 * server reads (PLAIN, as app/src/crypto/records.ts has them, both tested on server/tests/fixtures/
 * plaintext-fields.json), and plaintext only under pages that are `plain` (shared by link, or a calendar's database).
 * A device without the key, or an app from before encryption, gets "key-required"; a calendar of a database that isn't
 * plain, "encrypted": calendar apps couldn't read it.
 */
final readonly class Encryption
{
    /** A sealed value: this, then base64url. */
    public const string SEALED = 'enc1:';

    /** @var array<string, list<string>|'*'> */
    public const array PLAIN = [
        'page' => ['parent', 'position', 'deleted', 'purged', 'plain', 'files', 'remindAt', 'remindText'],
        'block' => ['page', 'parent', 'position', 'deleted', 'task', 'checked', 'remindAt', 'remindText', 'files'],
        'property' => ['database', 'position', 'deleted'],
        'view' => ['database', 'position', 'deleted'],
        'calendar' => ['database', 'position', 'deleted'],
        'space' => [],
        'settings' => '*',
        'favorite' => '*',
    ];

    public function __construct(
        private \PDO $pdo,
        private AccountEncryption $accounts,
    ) {}

    public static function isSealedField(string $type, string $field): bool
    {
        $plain = self::PLAIN[$type] ?? [];

        return $plain !== '*' && !in_array($field, $plain, true);
    }

    public static function isSealed(mixed $value): bool
    {
        return is_string($value) && str_starts_with($value, self::SEALED);
    }

    /**
     * Why the space doesn't take these changes, or null when it does: "key-required" for plaintext where it seals,
     * "encrypted" for a calendar of a database that isn't plain.
     *
     * @param list<Change> $changes
     */
    public function refusal(string $spaceId, array $changes): ?string
    {
        if (!$this->accounts->isEncrypted($spaceId)) {
            return null;
        }
        $records = $this->records($spaceId, $changes);
        // Each change as the records stand after those before it, in this push too.
        foreach ($changes as $change) {
            $record = $records[$change->record] ?? ['type' => $change->type, 'fields' => []];
            $fields = array_replace($record['fields'], $change->set);
            $records[$change->record] = ['type' => $record['type'], 'fields' => $fields];
            $plain = $this->isPlain($spaceId, $record['type'], $fields, $records);
            if ($record['type'] === 'calendar' && !$plain && ($fields['deleted'] ?? false) !== true) {
                return 'encrypted';
            }
            if ($plain) {
                continue;
            }
            foreach ($change->set as $field => $value) {
                if (self::isSealedField($record['type'], $field) && !self::isSealed($value)) {
                    return 'key-required';
                }
            }
        }

        return null;
    }

    /**
     * Whether a record of the space is plain: a page that says so, a block of such a page, and a database's property,
     * view or calendar of such a database.
     *
     * @param array<string, mixed>                                              $fields
     * @param array<string, array{type: string, fields: array<string, mixed>}> $records known so far, by id
     */
    private function isPlain(string $spaceId, string $type, array $fields, array &$records): bool
    {
        $page = match ($type) {
            'page' => null,
            'block' => $fields['page'] ?? null,
            'property', 'view', 'calendar' => $fields['database'] ?? null,
            default => false,
        };
        if ($page === false) {
            return false;
        }
        if ($page === null) {
            return self::isPlainValue($fields['plain'] ?? null);
        }
        if (!is_string($page)) {
            return false;
        }
        if (!isset($records[$page])) {
            $records += $this->load($spaceId, [$page]);
        }

        return ($records[$page]['type'] ?? null) === 'page' && self::isPlainValue($records[$page]['fields']['plain'] ?? null);
    }

    /**
     * The records these changes change, and the pages they belong to, as the server has them.
     *
     * @param list<Change> $changes
     *
     * @return array<string, array{type: string, fields: array<string, mixed>}>
     */
    private function records(string $spaceId, array $changes): array
    {
        $ids = [];
        foreach ($changes as $change) {
            $ids[] = $change->record;
            foreach (['page', 'database'] as $field) {
                if (is_string($change->set[$field] ?? null)) {
                    $ids[] = $change->set[$field];
                }
            }
        }
        $records = $this->load($spaceId, $ids);
        $more = [];
        foreach ($records as $record) {
            foreach (['page', 'database'] as $field) {
                if (is_string($record['fields'][$field] ?? null) && !isset($records[$record['fields'][$field]])) {
                    $more[] = $record['fields'][$field];
                }
            }
        }

        return $records + $this->load($spaceId, $more);
    }

    /**
     * @param list<string> $ids
     *
     * @return array<string, array{type: string, fields: array<string, mixed>}>
     */
    private function load(string $spaceId, array $ids): array
    {
        $records = [];
        foreach (array_chunk(array_values(array_unique($ids)), 500) as $chunk) {
            $statement = $this->pdo->prepare(
                'SELECT id, type, fields FROM records WHERE space_id = ? AND id IN (' . implode(',', array_fill(0, count($chunk), '?')) . ')',
            );
            $statement->execute([$spaceId, ...$chunk]);
            foreach ($statement->fetchAll(\PDO::FETCH_ASSOC) as $row) {
                assert(is_array($row) && is_string($row['id']) && is_string($row['type']) && is_string($row['fields']));
                $fields = json_decode($row['fields'], true);
                /** @var array<string, mixed> $fields */
                $fields = is_array($fields) ? $fields : [];
                $records[$row['id']] = ['type' => $row['type'], 'fields' => $fields];
            }
        }

        return $records;
    }

    /** Whether a page's `plain` says so: true, or, in time, a reason (app/src/store/derived.ts's isPlainValue()). */
    public static function isPlainValue(mixed $value): bool
    {
        return $value !== null && $value !== false && $value !== '' && $value !== 0;
    }
}
