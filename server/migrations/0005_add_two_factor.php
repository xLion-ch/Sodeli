<?php

declare(strict_types=1);

// Two-factor login by OTP: the user's secret (pending until confirmed with a code, then enabled), the last time step
// a code was accepted for, so no code works twice, one-time recovery codes by their SHA-256, and the tickets between a
// login's password and its code.
return [
    'ALTER TABLE users'
    . ' ADD COLUMN totp_secret VARCHAR(64) NULL,'
    . ' ADD COLUMN totp_enabled_at DATETIME NULL,'
    . ' ADD COLUMN totp_last_step BIGINT NULL',
    'CREATE TABLE recovery_codes ('
    . ' id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,'
    . ' user_id BIGINT UNSIGNED NOT NULL,'
    . ' code_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,'
    . ' used_at DATETIME NULL,'
    . ' KEY recovery_codes_user (user_id),'
    . ' CONSTRAINT recovery_codes_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE'
    . ') ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci',
    'CREATE TABLE login_tickets ('
    . ' id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,'
    . ' token_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,'
    . ' user_id BIGINT UNSIGNED NOT NULL,'
    . ' expires_at DATETIME NOT NULL,'
    . ' failures INT NOT NULL DEFAULT 0,'
    . ' UNIQUE KEY login_tickets_token_hash (token_hash),'
    . ' KEY login_tickets_expires (expires_at),'
    . ' CONSTRAINT login_tickets_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE'
    . ') ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci',
];
