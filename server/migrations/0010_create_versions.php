<?php

declare(strict_types=1);

// Pages' versions: snapshots a device made of a page (its title, icon, cover and blocks, as JSON), with who made it
// and on which device, kept apart from the sync's operation log and pruned as new ones arrive (Sync\Versions). The
// device's name is copied, so that it stays when the device is logged out.
return [
    'CREATE TABLE versions ('
    . ' space_id VARCHAR(22) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,'
    . ' id VARCHAR(22) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,'
    . ' page_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,'
    . ' made_at BIGINT UNSIGNED NOT NULL,'
    . ' user_id BIGINT UNSIGNED NULL,'
    . ' device_id BIGINT UNSIGNED NULL,'
    . ' device_name VARCHAR(100) NULL,'
    . ' snapshot MEDIUMTEXT NOT NULL,'
    . ' created_at DATETIME NOT NULL,'
    . ' PRIMARY KEY (space_id, id),'
    . ' KEY versions_page (space_id, page_id, made_at),'
    . ' CONSTRAINT versions_space FOREIGN KEY (space_id) REFERENCES spaces (id) ON DELETE CASCADE,'
    . ' CONSTRAINT versions_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE SET NULL,'
    . ' CONSTRAINT versions_device FOREIGN KEY (device_id) REFERENCES devices (id) ON DELETE SET NULL'
    . ') ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci',
];
