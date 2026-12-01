<?php

declare(strict_types=1);

// Failed attempts at something guarded, such as a login, by the SHA-256 of what they're counted by (an IP address,
// an email address), so that neither is stored as such.
return [
    'CREATE TABLE throttle ('
    . ' id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,'
    . ' key_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,'
    . ' attempted_at DATETIME NOT NULL,'
    . ' KEY throttle_key (key_hash, attempted_at),'
    . ' KEY throttle_attempted (attempted_at)'
    . ') ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci',
];
