<?php

declare(strict_types=1);

namespace Sodeli\Sync;

/**
 * A change: some fields of one record, set at a hybrid logical clock stamp. Per field, the change with the latest
 * stamp wins (app/src/store/merge.ts, and Changes::merge() here). The fields' values are JSON, decoded as objects, so
 * that {} and [] stay apart.
 */
final readonly class Change
{
    public const string ID = '/^[A-Za-z0-9_-]{22}$/';
    public const string RECORD = '/^[A-Za-z0-9_-]{1,64}$/';
    public const string TYPE = '/^[a-z][a-z0-9-]{0,31}$/';
    public const string STAMP = '/^\d{15}-[0-9a-z]{4}-[0-9a-f]{16}$/';
    public const string FIELD = '/^[A-Za-z][A-Za-z0-9_-]{0,63}$/';

    /**
     * How far a stamp's wall time may be past the server's, in milliseconds: a day, for a device's clock that's off.
     * Any later, and the stamp would win over every change for as long, or for good: no stamp comes after the last
     * possible one, and a device that took it would have no stamp left for its next change (app/src/store/hlc.ts).
     */
    public const int MAX_AHEAD_MS = 86_400_000;

    /** @param array<string, mixed> $set */
    public function __construct(
        public string $id,
        public string $record,
        public string $type,
        public array $set,
        public string $hlc,
    ) {}
}
