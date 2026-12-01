<?php

declare(strict_types=1);

// Where a file in the trash was last: the record that last set it, a block or a page (its cover), found in the
// operation log as the file goes into the trash. Restoring it puts it back there (app/src/store/fileRestore.ts).
return [
    'ALTER TABLE files ADD COLUMN last_record_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL,'
    . ' ADD COLUMN last_record_type VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NULL',
];
