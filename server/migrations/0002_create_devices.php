<?php

declare(strict_types=1);

// A device is one login with its bearer token, of which only the SHA-256 is kept, in hex.
return [
    'CREATE TABLE devices ('
    . ' id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,'
    . ' user_id BIGINT UNSIGNED NOT NULL,'
    . ' name VARCHAR(100) NOT NULL,'
    . ' token_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,'
    . ' created_at DATETIME NOT NULL,'
    . ' last_seen_at DATETIME NOT NULL,'
    . ' UNIQUE KEY devices_token_hash (token_hash),'
    . ' KEY devices_user (user_id),'
    . ' CONSTRAINT devices_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE'
    . ') ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci',
];
