<?php

declare(strict_types=1);

namespace Sodeli;

/**
 * The server's settings, from config.php (see config.example.php).
 */
final readonly class Config
{
    public function __construct(
        public bool $debug,
        public DatabaseConfig $db,
        public VersionsConfig $versions = new VersionsConfig(),
        public FilesConfig $files = new FilesConfig(),
        /**
         * The token an outside cron sends with its call to /api/cron, which sends tasks' reminders and updates the
         * server. Null when unset or too short: then there are no reminders, and updates only by the admin's click.
         */
        #[\SensitiveParameter]
        public ?string $cronToken = null,
        /** How emails are sent; null when config.php names no sender: then none are. */
        public ?MailConfig $mail = null,
        /** The login of the nightly backup's WebDAV (Backup\BackupDav); null for no WebDAV. */
        public ?BackupDavConfig $backupDav = null,
        /** Whether CalDAV's requests and answers are written to var/caldav/ (CalDav\Recorder), to see what a client sends. */
        public bool $recordCalDav = false,
        /**
         * Where updates come from instead of GitHub's latest release, and a public key they may be signed with besides
         * Update\ReleaseKey's: for the tests alone (Update\ReleaseFeed).
         */
        public ?string $updateFeed = null,
        public ?string $updateKey = null,
    ) {}

    public static function fromFile(string $file): self
    {
        if (!is_file($file)) {
            throw new \RuntimeException("{$file} is missing: copy config.example.php to config.php");
        }
        $values = require $file;
        if (!is_array($values) || !is_array($values['db'] ?? null)) {
            throw new \RuntimeException("{$file} must return an array with a 'db' array");
        }
        $db = $values['db'];

        return new self(
            debug: ($values['debug'] ?? false) === true,
            db: new DatabaseConfig(
                host: self::string($db, 'host'),
                port: is_int($db['port'] ?? null) ? $db['port'] : 3306,
                name: self::string($db, 'name'),
                user: self::string($db, 'user'),
                password: self::string($db, 'password'),
            ),
            versions: VersionsConfig::fromArray($values['versions'] ?? null),
            files: FilesConfig::fromArray($values['files'] ?? null),
            // reminders_token is its name from before the cron did more than reminders.
            cronToken: self::secret($values['cron_token'] ?? null) ?? self::secret($values['reminders_token'] ?? null),
            mail: MailConfig::fromArray($values['mail'] ?? null),
            backupDav: BackupDavConfig::fromArray($values['backup'] ?? null),
            recordCalDav: is_array($values['caldav'] ?? null) && ($values['caldav']['record'] ?? false) === true,
            updateFeed: is_string($values['update_feed'] ?? null) && $values['update_feed'] !== '' ? $values['update_feed'] : null,
            updateKey: is_string($values['update_key'] ?? null) && $values['update_key'] !== '' ? $values['update_key'] : null,
        );
    }

    /** A secret of at least 16 characters, so it can't be guessed: shorter counts as unset. */
    private static function secret(mixed $value): ?string
    {
        return is_string($value) && strlen(trim($value)) >= 16 ? trim($value) : null;
    }

    /** @param array<mixed> $values */
    private static function string(array $values, string $key): string
    {
        $value = $values[$key] ?? null;
        if (!is_string($value)) {
            throw new \RuntimeException("config.php: db.{$key} must be a string");
        }

        return $value;
    }
}
