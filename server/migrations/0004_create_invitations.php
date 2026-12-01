<?php

declare(strict_types=1);

// An admin's one-time link that makes one account. Only the token's SHA-256 is kept, in hex.
return [
    'CREATE TABLE invitations ('
    . ' id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,'
    . ' token_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,'
    . ' note VARCHAR(100) NULL,'
    . ' created_by BIGINT UNSIGNED NOT NULL,'
    . ' created_at DATETIME NOT NULL,'
    . ' expires_at DATETIME NOT NULL,'
    . ' used_at DATETIME NULL,'
    . ' used_by BIGINT UNSIGNED NULL,'
    . ' UNIQUE KEY invitations_token_hash (token_hash),'
    . ' CONSTRAINT invitations_created_by FOREIGN KEY (created_by) REFERENCES users (id) ON DELETE CASCADE,'
    . ' CONSTRAINT invitations_used_by FOREIGN KEY (used_by) REFERENCES users (id) ON DELETE SET NULL'
    . ') ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci',
];
