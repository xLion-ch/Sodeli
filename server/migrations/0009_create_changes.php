<?php

declare(strict_types=1);

// The sync's operation log: every change pushed to a space, numbered by seq, the cursor devices pull by. And every
// record's current state, merged from its changes field by field (Sync\Changes), for new devices to start from. The
// fields and their stamps are JSON objects, kept as text, which MariaDB has too.
return [
    'CREATE TABLE changes ('
    . ' seq BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,'
    . ' space_id VARCHAR(22) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,'
    . ' change_id VARCHAR(22) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,'
    . ' record_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,'
    . ' record_type VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,'
    . ' hlc CHAR(37) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,'
    . ' fields MEDIUMTEXT NOT NULL,'
    . ' user_id BIGINT UNSIGNED NULL,'
    . ' device_id BIGINT UNSIGNED NULL,'
    . ' created_at DATETIME NOT NULL,'
    . ' UNIQUE KEY changes_space_change (space_id, change_id),'
    . ' KEY changes_space_seq (space_id, seq),'
    . ' KEY changes_space_record (space_id, record_id),'
    . ' CONSTRAINT changes_space FOREIGN KEY (space_id) REFERENCES spaces (id) ON DELETE CASCADE,'
    . ' CONSTRAINT changes_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE SET NULL,'
    . ' CONSTRAINT changes_device FOREIGN KEY (device_id) REFERENCES devices (id) ON DELETE SET NULL'
    . ') ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci',
    'CREATE TABLE records ('
    . ' space_id VARCHAR(22) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,'
    . ' id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,'
    . ' type VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,'
    . ' fields MEDIUMTEXT NOT NULL,'
    . ' stamps MEDIUMTEXT NOT NULL,'
    . ' updated_seq BIGINT UNSIGNED NOT NULL,'
    . ' PRIMARY KEY (space_id, id),'
    . ' CONSTRAINT records_space FOREIGN KEY (space_id) REFERENCES spaces (id) ON DELETE CASCADE'
    . ') ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci',
];
