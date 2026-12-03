<?php

declare(strict_types=1);

// A link lasts while its maker is a member of its space (Sync\ShareLinks): the links of those who left a space, or
// whose account is gone, from before that rule, go.
return [
    'DELETE l FROM share_links l LEFT JOIN space_members m ON m.space_id = l.space_id AND m.user_id = l.created_by'
    . ' WHERE m.user_id IS NULL',
];
