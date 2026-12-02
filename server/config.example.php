<?php

declare(strict_types=1);

// Copy to config.php next to this file. config.php is never committed and never deployed: on the server it is placed
// once by hand, and the deploy leaves it alone. The values below match the local MySQL of compose.yaml.

return [
    // Shows error details in API responses. Never on in production.
    'debug' => false,
    // Makes the first account, the admin, on the app's setup screen, while the server has no users. At least 16
    // characters, such as from: php -r 'echo bin2hex(random_bytes(12)), PHP_EOL;'
    'setup_code' => '',
    // How long pages' versions are kept: every version for keep_all_days, then the last one per day until
    // keep_daily_days, then the last one per month.
    'versions' => [
        'keep_all_days' => 30,
        'keep_daily_days' => 365,
    ],
    // Files in pages: the blocks the editor offers for them, of image, video, audio and file (blocks that pages hold
    // already still show), and how much they may take, in MB, null for no limit: per file, for all of an account's
    // uploads, and for every file on the server. Files in the trash count until they're deleted. The web server may
    // limit a request's size too (Apache's LimitRequestBody), and PHP its time (max_execution_time). A file no page and
    // no kept version uses any more goes into a trash, and is deleted after trash_days.
    'files' => [
        'blocks' => ['image', 'video', 'audio', 'file'],
        'max_file_mb' => 50,
        'max_account_mb' => 2048,
        'max_server_mb' => 10240,
        'trash_days' => 30,
    ],
    // Reminders of tasks that fall due, sent as Web Push to the devices that asked for them in the settings. The server
    // runs nothing by itself: an outside cron service calls https://<server>/api/reminders/run every few minutes, with
    // this token as "Authorization: Bearer <token>" or as ?token=<token>. At least 16 characters, such as from:
    // php -r 'echo bin2hex(random_bytes(16)), PHP_EOL;'. Empty: no reminders.
    'reminders_token' => '',
    // Emails: invitation links, a space shared with someone, and tasks' reminders for those who ask for them in their
    // settings. From this sender, through this SMTP server ("tls" is STARTTLS, usually on port 587; "ssl" usually on
    // 465), or through PHP's mail() while the host is empty. An empty sender: no emails.
    'mail' => [
        'from' => '',
        'from_name' => 'Sodeli',
        'smtp' => [
            'host' => '',
            'port' => 587,
            'encryption' => 'tls',
            'username' => '',
            'password' => '',
        ],
    ],
    // Calendars in calendar apps, by CalDAV at https://<server>/caldav/, with the calendar passwords made in the app's
    // settings. record writes every CalDAV request and its answer to var/caldav/, the calendar password left out, to
    // see what a calendar app sends (and to make tests of it: server/tests/fixtures/caldav-client/). Off in production.
    'caldav' => [
        'record' => false,
    ],
    'db' => [
        'host' => '127.0.0.1',
        'port' => 3306,
        'name' => 'sodeli',
        'user' => 'sodeli',
        'password' => 'sodeli',
    ],
];
