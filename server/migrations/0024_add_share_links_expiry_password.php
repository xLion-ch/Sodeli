<?php

declare(strict_types=1);

// A link may end at a time (expires_at), and ask for a password (password_hash) before it shows anything
// (Sync\ShareLinks). Whoever typed it gets an unlock token for 30 days, kept as its SHA-256 (share_link_unlocks):
// it goes with the link, and with a change of its password.
return [
    'ALTER TABLE share_links ADD COLUMN expires_at DATETIME NULL, ADD COLUMN password_hash VARCHAR(255) NULL',
    'CREATE TABLE share_link_unlocks ('
    . ' id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,'
    . ' link_id BIGINT UNSIGNED NOT NULL,'
    . ' token_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,'
    . ' created_at DATETIME NOT NULL,'
    . ' expires_at DATETIME NOT NULL,'
    . ' UNIQUE KEY share_link_unlocks_token (token_hash),'
    . ' KEY share_link_unlocks_link (link_id),'
    . ' CONSTRAINT share_link_unlocks_link FOREIGN KEY (link_id) REFERENCES share_links (id) ON DELETE CASCADE'
    . ') ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci',
];
