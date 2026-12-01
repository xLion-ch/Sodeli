<?php

declare(strict_types=1);

// Passkeys (WebAuthn credentials): their ids and public keys, under a random handle per user, which the authenticator
// keeps instead of anything that names the user. And the challenges of the ceremonies under way, each used once.
return [
    'ALTER TABLE users ADD COLUMN passkey_handle CHAR(32) CHARACTER SET ascii COLLATE ascii_bin NULL',
    'CREATE TABLE passkeys ('
    . ' id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,'
    . ' user_id BIGINT UNSIGNED NOT NULL,'
    . ' credential_id VARCHAR(1400) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,'
    . ' public_key TEXT NOT NULL,'
    . ' sign_count INT UNSIGNED NULL,'
    . ' name VARCHAR(100) NOT NULL,'
    . ' created_at DATETIME NOT NULL,'
    . ' last_used_at DATETIME NULL,'
    . ' UNIQUE KEY passkeys_credential (credential_id),'
    . ' KEY passkeys_user (user_id),'
    . ' CONSTRAINT passkeys_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE'
    . ') ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci',
    'CREATE TABLE passkey_challenges ('
    . ' id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,'
    . ' token_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,'
    . ' challenge VARCHAR(100) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,'
    . ' purpose VARCHAR(16) NOT NULL,'
    . ' user_id BIGINT UNSIGNED NULL,'
    . ' expires_at DATETIME NOT NULL,'
    . ' UNIQUE KEY passkey_challenges_token_hash (token_hash),'
    . ' KEY passkey_challenges_expires (expires_at),'
    . ' CONSTRAINT passkey_challenges_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE'
    . ') ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci',
];
