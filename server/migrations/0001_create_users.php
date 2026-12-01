<?php

declare(strict_types=1);

return [
    'CREATE TABLE users ('
    . ' id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,'
    . ' email VARCHAR(254) NOT NULL,'
    . ' name VARCHAR(100) NOT NULL,'
    . ' password_hash VARCHAR(255) NOT NULL,'
    . ' is_admin TINYINT(1) NOT NULL DEFAULT 0,'
    . ' created_at DATETIME NOT NULL,'
    . ' UNIQUE KEY users_email (email)'
    . ') ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci',
];
