<?php

declare(strict_types=1);

// Resets of forgotten passwords (Account\PasswordResets): a link the admin makes ("link"), or a code emailed to the
// account ("email"). Only a secret's SHA-256 is kept; a code counts its wrong tries.
return [
    'CREATE TABLE password_resets ('
    . ' id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,'
    . ' user_id BIGINT UNSIGNED NOT NULL,'
    . ' kind VARCHAR(5) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,'
    . ' secret_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,'
    . ' created_by BIGINT UNSIGNED NULL,'
    . ' created_at DATETIME NOT NULL,'
    . ' expires_at DATETIME NOT NULL,'
    . ' failures INT UNSIGNED NOT NULL DEFAULT 0,'
    . ' KEY password_resets_secret (secret_hash),'
    . ' KEY password_resets_user (user_id, kind),'
    . ' CONSTRAINT password_resets_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,'
    . ' CONSTRAINT password_resets_created_by FOREIGN KEY (created_by) REFERENCES users (id) ON DELETE SET NULL'
    . ') ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci',
];
