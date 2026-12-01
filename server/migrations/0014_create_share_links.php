<?php

declare(strict_types=1);

// Read-only links: each shows a page and its subpages to anyone who has it, without a login (Sync\ShareLinks). As for
// devices and invitations, only the token's SHA-256 is kept: the link shows once, as it's made.
return [
    'CREATE TABLE share_links ('
    . ' id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,'
    . ' token_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,'
    . ' space_id VARCHAR(22) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,'
    . ' page_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,'
    . ' created_by BIGINT UNSIGNED NULL,'
    . ' created_at DATETIME NOT NULL,'
    . ' UNIQUE KEY share_links_token (token_hash),'
    . ' KEY share_links_page (space_id, page_id),'
    . ' CONSTRAINT share_links_space FOREIGN KEY (space_id) REFERENCES spaces (id) ON DELETE CASCADE,'
    . ' CONSTRAINT share_links_user FOREIGN KEY (created_by) REFERENCES users (id) ON DELETE SET NULL'
    . ') ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci',
];
