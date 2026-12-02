<?php

declare(strict_types=1);

// Calendar passwords are devices too, of kind "caldav": named by the account, valid for CalDAV alone (Account\
// CalendarPasswords), and logged out like any other. Every device before them is the app's.
return [
    "ALTER TABLE devices ADD COLUMN kind VARCHAR(8) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'app' AFTER user_id",
];
