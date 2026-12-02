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
        /** The code that makes the first account, the admin, while there are no users. Null when unset or too short. */
        #[\SensitiveParameter]
        public ?string $setupCode = null,
        public VersionsConfig $versions = new VersionsConfig(),
        public FilesConfig $files = new FilesConfig(),
        /**
         * The token an outside cron sends with its call to /api/reminders/run, which sends tasks' reminders. Null when
         * unset or too short: then there are no reminders.
         */
        #[\SensitiveParameter]
        public ?string $remindersToken = null,
        /** How emails are sent; null when config.php names no sender: then none are. */
        public ?MailConfig $mail = null,
        /** Whether CalDAV's requests and answers are written to var/caldav/ (CalDav\Recorder), to see what a client sends. */
        public bool $recordCalDav = false,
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
            setupCode: self::setupCode($values['setup_code'] ?? null),
            versions: VersionsConfig::fromArray($values['versions'] ?? null),
            files: FilesConfig::fromArray($values['files'] ?? null),
            remindersToken: self::setupCode($values['reminders_token'] ?? null),
            mail: MailConfig::fromArray($values['mail'] ?? null),
            recordCalDav: is_array($values['caldav'] ?? null) && ($values['caldav']['record'] ?? false) === true,
        );
    }

    /** A secret of at least 16 characters, so it can't be guessed: shorter counts as unset. */
    private static function setupCode(mixed $value): ?string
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
