<?php

declare(strict_types=1);

namespace Sodeli\Push;

/**
 * Tasks' reminders: an unchecked check list item whose `remindAt` (set by the device from its due date, in
 * milliseconds) is due, and a database's row whose `remindAt` the device set from a date its database reminds of (a
 * date property's rows as tasks), which it takes away once the row is done. Kept as its block's record changes, from the record as it is then, and claimed once each,
 * so that two runs at once never send one twice. A new time makes it due again.
 *
 * In an encrypted space the server can't read a task's text or kind: the device writes `task` and
 * `checked` in plaintext, which count as the kind and the checkbox do, and the reminder's text sealed in `remindText`,
 * which is kept as it is (`sealed`) for the devices to open.
 */
final readonly class Reminders
{
    /** At most this many characters of a task's text in its reminder. */
    public const int TEXT_MAX = 200;

    public function __construct(private \PDO $pdo) {}

    /**
     * Brings the reminders of the space's records with these ids up to date with them.
     *
     * @param list<string> $recordIds
     */
    public function recordsChanged(string $spaceId, array $recordIds): void
    {
        $recordIds = array_values(array_unique($recordIds));
        if ($recordIds === []) {
            return;
        }
        $statement = $this->pdo->prepare(
            "SELECT id, type, fields FROM records WHERE space_id = ? AND type IN ('block', 'page') AND id IN (" . implode(', ', array_fill(0, count($recordIds), '?')) . ')',
        );
        $statement->execute([$spaceId, ...$recordIds]);
        $upsert = $this->pdo->prepare(
            'INSERT INTO reminders (space_id, record_id, page_id, remind_at, text, sealed) VALUES (?, ?, ?, ?, ?, ?)'
            // sent_at first: it compares with the time before this one replaces it.
            . ' ON DUPLICATE KEY UPDATE sent_at = IF(remind_at = VALUES(remind_at), sent_at, NULL),'
            . ' remind_at = VALUES(remind_at), page_id = VALUES(page_id), text = VALUES(text), sealed = VALUES(sealed)',
        );
        $delete = $this->pdo->prepare('DELETE FROM reminders WHERE space_id = ? AND record_id = ?');
        $found = [];
        foreach ($statement->fetchAll() as $row) {
            assert(is_array($row) && is_string($row['id']) && is_string($row['type']) && is_string($row['fields']));
            $found[$row['id']] = true;
            $reminder = $row['type'] === 'page' ? self::rowReminderOf($row['id'], $row['fields']) : self::reminderOf($row['fields']);
            if ($reminder === null) {
                $delete->execute([$spaceId, $row['id']]);
            } else {
                $upsert->execute([$spaceId, $row['id'], $reminder['page'], $reminder['remindAt'], $reminder['text'], $reminder['sealed']]);
            }
        }
        foreach ($recordIds as $id) {
            if (!isset($found[$id])) {
                $delete->execute([$spaceId, $id]);
            }
        }
    }

    /**
     * Claims the reminders due by `$now` (milliseconds), at most `$limit`, oldest first: each is marked sent as it's
     * claimed, by one run alone.
     *
     * @return list<array{space: string, record: string, page: string, remindAt: int, text: string, sealed: ?string}>
     */
    public function claimDue(int $now, int $limit): array
    {
        $statement = $this->pdo->prepare(
            'SELECT space_id, record_id, page_id, remind_at, text, sealed FROM reminders WHERE sent_at IS NULL AND remind_at <= ? ORDER BY remind_at LIMIT ' . $limit,
        );
        $statement->execute([$now]);
        $claim = $this->pdo->prepare(
            'UPDATE reminders SET sent_at = UTC_TIMESTAMP() WHERE space_id = ? AND record_id = ? AND remind_at = ? AND sent_at IS NULL',
        );
        $claimed = [];
        foreach ($statement->fetchAll() as $row) {
            assert(is_array($row) && is_string($row['space_id']) && is_string($row['record_id']) && is_string($row['page_id']) && is_numeric($row['remind_at']) && is_string($row['text']));
            $claim->execute([$row['space_id'], $row['record_id'], $row['remind_at']]);
            if ($claim->rowCount() === 1) {
                $claimed[] = [
                    'space' => $row['space_id'],
                    'record' => $row['record_id'],
                    'page' => $row['page_id'],
                    'remindAt' => (int) $row['remind_at'],
                    'text' => $row['text'],
                    'sealed' => is_string($row['sealed']) ? $row['sealed'] : null,
                ];
            }
        }

        return $claimed;
    }

    /** A page's title, or null when the space doesn't have it or has it in the trash (itself, or a page above it). */
    public function pageTitle(string $spaceId, string $pageId): ?string
    {
        $statement = $this->pdo->prepare("SELECT fields FROM records WHERE space_id = ? AND id = ? AND type = 'page'");
        $title = null;
        $seen = [];
        for ($id = $pageId; $id !== null && !isset($seen[$id]) && count($seen) < 100;) {
            $seen[$id] = true;
            $statement->execute([$spaceId, $id]);
            $fields = $statement->fetchColumn();
            $page = is_string($fields) ? json_decode($fields, true) : null;
            if (!is_array($page) || ($page['deleted'] ?? false) === true) {
                return null;
            }
            $title ??= is_string($page['title'] ?? null) ? $page['title'] : '';
            $id = is_string($page['parent'] ?? null) ? $page['parent'] : null;
        }

        return $title;
    }

    /**
     * What a row reminds of, if anything: itself, its title as the reminder's.
     *
     * @return array{page: string, remindAt: int, text: string, sealed: ?string}|null
     */
    private static function rowReminderOf(string $id, string $json): ?array
    {
        $fields = json_decode($json, true);
        if (!is_array($fields) || !is_int($fields['remindAt'] ?? null) || ($fields['deleted'] ?? false) === true) {
            return null;
        }

        return ['page' => $id, 'remindAt' => $fields['remindAt'], 'text' => '', 'sealed' => self::sealed($fields)];
    }

    /** @return array{page: string, remindAt: int, text: string, sealed: ?string}|null what a block's fields remind of, if anything */
    private static function reminderOf(string $json): ?array
    {
        $fields = json_decode($json, true);
        if (!is_array($fields)) {
            return null;
        }
        $remindAt = $fields['remindAt'] ?? null;
        $props = is_array($fields['props'] ?? null) ? $fields['props'] : [];
        $task = ($fields['kind'] ?? null) === 'checkListItem' || ($fields['task'] ?? null) === true;
        $checked = ($props['checked'] ?? false) === true || ($fields['checked'] ?? null) === true;
        if (!$task || !is_int($remindAt) || $checked || ($fields['deleted'] ?? false) === true || !is_string($fields['page'] ?? null)) {
            return null;
        }
        $text = trim(preg_replace('/\s+/u', ' ', self::text($fields['content'] ?? null)) ?? '');

        return [
            'page' => $fields['page'],
            'remindAt' => $remindAt,
            'text' => (string) preg_replace('/^(.{0,' . self::TEXT_MAX . '}).*$/su', '$1', $text),
            'sealed' => self::sealed($fields),
        ];
    }

    /**
     * The reminder's text as the device sealed it, in an encrypted space, or null.
     *
     * @param array<mixed> $fields
     */
    private static function sealed(array $fields): ?string
    {
        $sealed = $fields['remindText'] ?? null;

        return is_string($sealed) && str_starts_with($sealed, 'enc1:') && strlen($sealed) <= 4000
            && preg_match('/^enc1:[A-Za-z0-9_-]+$/', $sealed) === 1 ? $sealed : null;
    }

    /** Inline content's text: its text, and its links' text. */
    private static function text(mixed $content): string
    {
        if (!is_array($content)) {
            return '';
        }
        $text = '';
        foreach ($content as $item) {
            if (!is_array($item)) {
                continue;
            }
            if (($item['type'] ?? null) === 'text' && is_string($item['text'] ?? null)) {
                $text .= $item['text'];
            } elseif (($item['type'] ?? null) === 'link') {
                $text .= self::text($item['content'] ?? null);
            }
        }

        return $text;
    }
}
