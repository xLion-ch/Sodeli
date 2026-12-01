<?php

declare(strict_types=1);

// Reminders of tasks (check list items with a due date), kept from the blocks' records as changes are pushed
// (Push\Reminders), and sent by the outside cron's call as Web Push: remind_at in milliseconds, sent_at once it's sent.
// Push subscriptions: one per device that asked for reminders, which go with the device.
return [
    'CREATE TABLE reminders ('
    . ' space_id VARCHAR(22) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,'
    . ' record_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,'
    . ' page_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,'
    . ' remind_at BIGINT NOT NULL,'
    . ' text VARCHAR(500) NOT NULL,'
    . ' sent_at DATETIME NULL,'
    . ' PRIMARY KEY (space_id, record_id),'
    . ' KEY reminders_due (sent_at, remind_at),'
    . ' CONSTRAINT reminders_space FOREIGN KEY (space_id) REFERENCES spaces (id) ON DELETE CASCADE'
    . ') ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci',
    'CREATE TABLE push_subscriptions ('
    . ' device_id BIGINT UNSIGNED NOT NULL PRIMARY KEY,'
    . ' user_id BIGINT UNSIGNED NOT NULL,'
    . ' endpoint VARCHAR(1000) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,'
    . ' p256dh VARCHAR(100) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,'
    . ' auth VARCHAR(50) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,'
    . ' created_at DATETIME NOT NULL,'
    . ' KEY push_subscriptions_user (user_id),'
    . ' CONSTRAINT push_subscriptions_device FOREIGN KEY (device_id) REFERENCES devices (id) ON DELETE CASCADE,'
    . ' CONSTRAINT push_subscriptions_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE'
    . ') ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci',
];
