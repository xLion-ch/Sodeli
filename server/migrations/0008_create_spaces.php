<?php

declare(strict_types=1);

// Spaces: what syncs, and from Phase 6 what's shared. Their ids are made where they're created, on the server or
// offline on a device: 22 characters of base64url. Every account has a personal space, made with it; this gives one
// to the accounts made before (an id of hex digits, which is base64url too).
return [
    'CREATE TABLE spaces ('
    . ' id VARCHAR(22) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,'
    . ' personal_of BIGINT UNSIGNED NULL,'
    . ' created_at DATETIME NOT NULL,'
    . ' UNIQUE KEY spaces_personal_of (personal_of),'
    . ' CONSTRAINT spaces_personal_of FOREIGN KEY (personal_of) REFERENCES users (id) ON DELETE SET NULL'
    . ') ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci',
    'CREATE TABLE space_members ('
    . ' space_id VARCHAR(22) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,'
    . ' user_id BIGINT UNSIGNED NOT NULL,'
    . " role VARCHAR(8) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,"
    . ' created_at DATETIME NOT NULL,'
    . ' PRIMARY KEY (space_id, user_id),'
    . ' KEY space_members_user (user_id),'
    . ' CONSTRAINT space_members_space FOREIGN KEY (space_id) REFERENCES spaces (id) ON DELETE CASCADE,'
    . ' CONSTRAINT space_members_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE'
    . ') ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci',
    'INSERT INTO spaces (id, personal_of, created_at)'
    . ' SELECT SUBSTRING(MD5(CONCAT(id, RAND(), UTC_TIMESTAMP(6))), 1, 22), id, UTC_TIMESTAMP() FROM users',
    "INSERT INTO space_members (space_id, user_id, role, created_at)"
    . " SELECT id, personal_of, 'owner', UTC_TIMESTAMP() FROM spaces WHERE personal_of IS NOT NULL",
];
