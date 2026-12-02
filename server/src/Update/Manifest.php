<?php

declare(strict_types=1);

namespace Sodeli\Update;

/**
 * A release's sodeli-server.json, which CI writes beside the server package (bin/package.php) and the release job
 * signs: which version, what it needs, and the package with its size and SHA-256.
 */
final readonly class Manifest
{
    /** How migrations are written: files that return a list of SQL statements. A server runs only those it knows. */
    public const int MIGRATION_FORMAT = 1;

    public function __construct(
        public string $version,
        /** The lowest PHP version it runs on. */
        public string $php,
        /** @var list<string> the PHP extensions it needs */
        public array $extensions,
        public string $package,
        public int $size,
        public string $sha256,
        public int $migrationFormat,
        /** Whether the API pauses while it migrates. */
        public bool $maintenance,
        public string $notes,
    ) {}

    /** @throws UpdateError "manifest-invalid" */
    public static function parse(string $json): self
    {
        $data = json_decode($json, true);
        $package = is_array($data) ? ($data['package'] ?? null) : null;
        if (!is_array($data) || !is_array($package)
            || !is_string($data['version'] ?? null) || preg_match('/^[0-9]+\.[0-9]+\.[0-9]+$/', $data['version']) !== 1
            || !is_string($data['php'] ?? null) || !is_array($data['extensions'] ?? null)
            || !is_string($package['name'] ?? null) || preg_match('/^[A-Za-z0-9._-]+\.zip$/', $package['name']) !== 1
            || !is_int($package['size'] ?? null) || $package['size'] < 1
            || !is_string($package['sha256'] ?? null) || preg_match('/^[0-9a-f]{64}$/', $package['sha256']) !== 1
            || !is_int($data['migrationFormat'] ?? null)) {
            throw new UpdateError('manifest-invalid');
        }

        return new self(
            version: $data['version'],
            php: $data['php'],
            extensions: array_values(array_filter($data['extensions'], is_string(...))),
            package: $package['name'],
            size: $package['size'],
            sha256: $package['sha256'],
            migrationFormat: $data['migrationFormat'],
            maintenance: ($data['maintenance'] ?? false) === true,
            notes: is_string($data['notes'] ?? null) ? $data['notes'] : '',
        );
    }

    /**
     * What keeps this server from running it, as an UpdateError's codes: "php", "extension:<name>", "format".
     *
     * @return list<string>
     */
    public function problems(): array
    {
        $problems = [];
        if (version_compare(PHP_VERSION, $this->php, '<')) {
            $problems[] = 'php';
        }
        foreach ($this->extensions as $extension) {
            if (!extension_loaded($extension)) {
                $problems[] = "extension:{$extension}";
            }
        }
        if ($this->migrationFormat !== self::MIGRATION_FORMAT) {
            $problems[] = 'format';
        }

        return $problems;
    }
}
