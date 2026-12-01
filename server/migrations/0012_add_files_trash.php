<?php

declare(strict_types=1);

// The file trash: a file that no block, no page's cover and no kept version uses any more is in it from trashed_at,
// and deleted for good once it has been there for config.php's files.trash_days (Sync\FileTrash).
return [
    'ALTER TABLE files ADD COLUMN trashed_at DATETIME NULL, ADD KEY files_trashed (trashed_at)',
];
