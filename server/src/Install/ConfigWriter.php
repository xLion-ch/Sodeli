<?php

declare(strict_types=1);

namespace Sodeli\Install;

use Sodeli\DatabaseConfig;
use Sodeli\MailConfig;
use Sodeli\Paths;

/**
 * Writes config.php from what the installer asked, with config.example.php's comments, so that an admin who edits it
 * later by FTP finds every setting explained, and the defaults for what the installer doesn't ask. ConfigWriterTest
 * keeps its keys and config.example.php's in step.
 */
final readonly class ConfigWriter
{
    public function __construct(private Paths $paths) {}

    public static function render(DatabaseConfig $db, ?MailConfig $mail, #[\SensitiveParameter] string $cronToken): string
    {
        $v = static fn(mixed $value): string => var_export($value, true);
        $from = $v($mail->from ?? '');
        $fromName = $v($mail->fromName ?? 'Sodeli');
        $host = $v($mail->host ?? '');
        $port = $v($mail->port ?? 587);
        $encryption = $v($mail->encryption ?? 'tls');
        $username = $v($mail->username ?? '');
        $password = $v($mail->password ?? '');
        $written = gmdate('Y-m-d');

        return <<<PHP
            <?php

            declare(strict_types=1);

            // Sodeli's settings, written by the installer on {$written}. Edit them here, by FTP: they take effect with the
            // next request. config.example.php, beside this file, has every setting with its default. Never share this
            // file: it holds the database's password and the cron's token.

            return [
                // Shows error details in API responses. Never on in production.
                'debug' => false,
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
                // The server runs nothing by itself: an outside cron service calls https://<server>/api/cron every five minutes,
                // with this token as "Authorization: Bearer <token>", never in the address. Each call sends the tasks' reminders
                // that are due (Web Push, and emails) and, as the admin's settings say, checks for and installs updates. At least
                // 16 characters. Empty: no reminders, and updates only from the settings.
                'cron_token' => {$v($cronToken)},
                // Emails: invitation links, a space shared with someone, tasks' reminders for those who ask for them in their
                // settings, and new releases to the admins. From this sender, through this SMTP server ("tls" is STARTTLS,
                // usually on port 587; "ssl" usually on 465), or through PHP's mail() while the host is empty. An empty sender: no
                // emails.
                'mail' => [
                    'from' => {$from},
                    'from_name' => {$fromName},
                    'smtp' => [
                        'host' => {$host},
                        'port' => {$port},
                        'encryption' => {$encryption},
                        'username' => {$username},
                        'password' => {$password},
                    ],
                ],
                // Each night the cron (cron_token above) backs the server up into var/backup/: its first call after midnight, in
                // PHP's time zone, starts it, and those after it finish it. It's the admin's backup (settings › Backup) as a
                // folder, without the files, which stay in var/files/. With a user name and a password of at least 16 characters
                // here, a sync tool, such as a NAS's, fetches it by WebDAV at https://<server>/backup/, read-only:
                // sodeli-backup.json, tables/ and files/, which zipped is the admin's backup. It holds every account's pages and
                // the server's secrets. Empty: no WebDAV.
                'backup' => [
                    'webdav' => [
                        'username' => '',
                        'password' => '',
                    ],
                ],
                // Calendars in calendar apps, by CalDAV at https://<server>/caldav/, with the calendar passwords made in the app's
                // settings. record writes every CalDAV request and its answer to var/caldav/, the calendar password left out, to
                // see what a calendar app sends. Off in production.
                'caldav' => [
                    'record' => false,
                ],
                'db' => [
                    'host' => {$v($db->host)},
                    'port' => {$v($db->port)},
                    'name' => {$v($db->name)},
                    'user' => {$v($db->user)},
                    'password' => {$v($db->password)},
                ],
            ];

            PHP;
    }

    /**
     * Writes config.php, readable by PHP's user alone, whole or not at all, and never over one that's there: two
     * installers at once, one wins. False when its folder isn't writable, or config.php is there already.
     */
    public function write(string $contents): bool
    {
        $file = $this->paths->config();
        $temporary = $file . '.' . bin2hex(random_bytes(4));
        if (@file_put_contents($temporary, $contents) === false) {
            return false;
        }
        @chmod($temporary, 0o600);
        $written = @link($temporary, $file);
        @unlink($temporary);

        return $written;
    }
}
