<?php

declare(strict_types=1);

namespace Sodeli\Sync;

/** A member's role in a space. Owners manage the space and its members, editors change it, readers only read. */
enum Role: string
{
    case Owner = 'owner';
    case Editor = 'editor';
    case Reader = 'reader';

    public function canWrite(): bool
    {
        return $this !== self::Reader;
    }
}
