<?php

declare(strict_types=1);

// One-time codes that carry a login from the browser to the desktop app, bound to the app's PKCE-like challenge (the
// base64url SHA-256 of a verifier only the app knows). Only the code's SHA-256 is kept.
return [
    'CREATE TABLE handoff_codes ('
    . ' id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,'
    . ' code_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,'
    . ' challenge CHAR(43) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,'
    . ' user_id BIGINT UNSIGNED NOT NULL,'
    . ' expires_at DATETIME NOT NULL,'
    . ' UNIQUE KEY handoff_codes_code_hash (code_hash),'
    . ' KEY handoff_codes_expires (expires_at),'
    . ' CONSTRAINT handoff_codes_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE'
    . ') ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci',
];
