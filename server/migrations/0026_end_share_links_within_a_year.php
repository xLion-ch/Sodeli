<?php

declare(strict_types=1);

// A link ends a year ahead at most (Sync\ShareLinks::MAX_AHEAD): those that had no end, or one further ahead, end a
// year from this update.
return [
    'UPDATE share_links SET expires_at = UTC_TIMESTAMP() + INTERVAL 1 YEAR'
    . ' WHERE expires_at IS NULL OR expires_at > UTC_TIMESTAMP() + INTERVAL 1 YEAR',
];
