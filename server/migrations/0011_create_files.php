<?php

declare(strict_types=1);

// Files in pages: images, attachments, video and audio, which a device added and uploaded (Sync\Files). Their
// contents are files in var/files/, outside the document root; this is what the server knows of them. A file's id is
// made on the device, as a record's is, and its blocks refer to it by that id. The device's name is copied, as for
// versions, so that it stays when the device is logged out.
return [
    'CREATE TABLE files ('
    . ' space_id VARCHAR(22) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,'
    . ' id VARCHAR(22) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,'
    . ' name VARCHAR(255) NOT NULL,'
    . ' type VARCHAR(127) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,'
    . ' size BIGINT UNSIGNED NOT NULL,'
    . ' user_id BIGINT UNSIGNED NULL,'
    . ' device_id BIGINT UNSIGNED NULL,'
    . ' device_name VARCHAR(100) NULL,'
    . ' created_at DATETIME NOT NULL,'
    . ' PRIMARY KEY (space_id, id),'
    . ' KEY files_user (user_id),'
    . ' CONSTRAINT files_space FOREIGN KEY (space_id) REFERENCES spaces (id) ON DELETE CASCADE,'
    . ' CONSTRAINT files_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE SET NULL,'
    . ' CONSTRAINT files_device FOREIGN KEY (device_id) REFERENCES devices (id) ON DELETE SET NULL'
    . ') ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci',
];
