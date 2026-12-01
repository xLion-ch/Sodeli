<?php

declare(strict_types=1);

// Links that edit, not only show: whoever has one edits the page and its subpages, as the link's maker
// (Sync\SharedPages::allows()). Off unless chosen as the link is made.
return [
    'ALTER TABLE share_links ADD COLUMN editable TINYINT(1) NOT NULL DEFAULT 0',
];
