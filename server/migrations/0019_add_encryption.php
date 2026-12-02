<?php

declare(strict_types=1);

// Encryption, optional per account (Account\Encryption): its state ("off", "enabling", "on",
// "disabling"), the salt its devices derive their keys with, and the check that tells the right key, a known text
// sealed with it. The server never sees the key. A space is encrypted while its owner, its only member, says so; its
// changes up to compacted_seq are gone (Sync\Changes::compact()), so a device that pulled less starts over from its records.
// A task's reminder in an encrypted space carries its text sealed, for the devices alone to open.
return [
    "ALTER TABLE users ADD COLUMN encryption VARCHAR(9) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'off',"
    . ' ADD COLUMN encryption_salt VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL,'
    . ' ADD COLUMN encryption_check VARCHAR(255) CHARACTER SET ascii COLLATE ascii_bin NULL',
    'ALTER TABLE spaces ADD COLUMN encrypted TINYINT(1) NOT NULL DEFAULT 0,'
    . ' ADD COLUMN compacted_seq BIGINT UNSIGNED NOT NULL DEFAULT 0',
    'ALTER TABLE reminders ADD COLUMN sealed TEXT CHARACTER SET ascii COLLATE ascii_bin NULL',
];
