<?php

declare(strict_types=1);

namespace Sodeli\Sync;

use Sodeli\Push\Reminders;

/**
 * A push of changes into a space, and what follows from it: the file trash looks at the files those records used and
 * use now, pages deleted for good lose their versions, and tasks' reminders follow their blocks and rows. For a device's push
 * (ChangesAction) and an editable link's (SharedChangesAction) alike.
 */
final readonly class Pushes
{
    public function __construct(
        private Changes $changes,
        private FileTrash $trash,
        private Reminders $reminders,
        private Versions $versions,
    ) {}

    /**
     * @param list<Change> $changes
     *
     * @return int how many were new
     */
    public function push(string $spaceId, int $userId, ?int $deviceId, array $changes): int
    {
        $records = array_map(static fn(Change $change): string => $change->record, $changes);
        $before = $this->trash->recordRefs($spaceId, $records);
        $stored = $this->changes->push($spaceId, $userId, $deviceId, $changes);
        $this->trash->recordsChanged($spaceId, $before, $this->trash->recordRefs($spaceId, $records));
        // Pages deleted for good lose their versions, and the files only those used go into the file trash.
        $purged = array_values(array_map(
            static fn(Change $change): string => $change->record,
            array_filter($changes, static fn(Change $change): bool => $change->type === 'page' && ($change->set['purged'] ?? null) === true),
        ));
        if ($purged !== []) {
            $this->trash->versionsChanged($spaceId, [], $this->versions->deletePages($spaceId, $purged));
        }
        $this->trash->purge();
        $this->reminders->recordsChanged($spaceId, array_values(array_map(
            static fn(Change $change): string => $change->record,
            array_filter($changes, static fn(Change $change): bool => $change->type === 'block' || $change->type === 'page'),
        )));

        return $stored;
    }
}
