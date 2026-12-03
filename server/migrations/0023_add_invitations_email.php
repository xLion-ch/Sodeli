<?php

declare(strict_types=1);

// An invitation's address: the one the admin emailed it to, which alone may join with it (email), and the address
// a code was emailed to, to confirm it, with the code's SHA-256, its end and its wrong tries (code_*).
return [
    'ALTER TABLE invitations'
    . ' ADD COLUMN email VARCHAR(254) NULL,'
    . ' ADD COLUMN code_email VARCHAR(254) NULL,'
    . ' ADD COLUMN code_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL,'
    . ' ADD COLUMN code_expires_at DATETIME NULL,'
    . ' ADD COLUMN code_failures INT UNSIGNED NOT NULL DEFAULT 0',
];
