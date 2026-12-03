<?php

declare(strict_types=1);

namespace Sodeli\Install;

use Sodeli\Paths;

/**
 * The code that unlocks the installer, so that only whoever can read the server's files installs it, not whoever finds
 * a fresh upload first. Made while the server has no admin, in a file of var/ (outside the document root) whose name
 * starts with install-code- and goes on at random, which the admin opens by FTP; deleted once the admin exists. 25
 * characters of an alphabet without look-alikes (125 bits), in groups of five. Matched without regard to case, spaces
 * or dashes.
 *
 * An address may get it wrong MAX_FAILURES times within WINDOW_SECONDS. The attempts are kept in a file, not in the
 * database's throttle table, since the installer runs before there is a database.
 */
final readonly class InstallCode
{
    public const int MAX_FAILURES = 10;
    public const int WINDOW_SECONDS = 15 * 60;
    private const string ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

    public function __construct(private Paths $paths) {}

    /** Makes the code, unless there is one. */
    public function ensure(): void
    {
        $files = $this->paths->installCodes();
        $legacy = $this->paths->var() . '/install-code';
        if (in_array($legacy, $files, true)) {
            // As servers named it before, which anyone can guess: renamed, unless one of the new names is there.
            if (count($files) > 1 || !@rename($legacy, $this->paths->newInstallCode())) {
                @unlink($legacy);
            }
            $files = $this->paths->installCodes();
        }
        if ($files !== []) {
            return;
        }
        $file = $this->paths->newInstallCode();
        $folder = dirname($file);
        if (!is_dir($folder) && !@mkdir($folder, 0o770, true) && !is_dir($folder)) {
            throw new \RuntimeException("Can't make {$folder}");
        }
        $code = '';
        for ($i = 0; $i < 25; $i++) {
            $code .= self::ALPHABET[random_int(0, 31)] . ($i % 5 === 4 && $i < 24 ? '-' : '');
        }
        $text = "{$code}\n\nSodeli's install code: type it into the installer in your browser. It works until the installation is done, and is\ndeleted then.\n";
        // Written whole, then moved into place.
        $temporary = "{$folder}/.install-code." . bin2hex(random_bytes(4));
        if (file_put_contents($temporary, $text) === false) {
            throw new \RuntimeException("Can't write {$file}");
        }
        @chmod($temporary, 0o600);
        if (!@rename($temporary, $file)) {
            @unlink($temporary);

            throw new \RuntimeException("Can't write {$file}");
        }
        // Another request may have made one meanwhile: the first by name stays (as code() reads it), the others go.
        foreach (array_slice($this->paths->installCodes(), 1) as $other) {
            @unlink($other);
        }
    }

    /**
     * Checks a code an address typed.
     *
     * @return 'right'|'wrong'|'blocked'
     */
    public function check(#[\SensitiveParameter] string $code, string $address): string
    {
        $failures = $this->failures();
        $key = hash('sha256', $address);
        $now = time();
        $recent = array_values(array_filter($failures[$key] ?? [], static fn(int $at): bool => $at > $now - self::WINDOW_SECONDS));
        if (count($recent) >= self::MAX_FAILURES) {
            return 'blocked';
        }
        $expected = self::normalize($this->code());
        if (strlen($expected) >= 16 && hash_equals($expected, self::normalize($code))) {
            return 'right';
        }
        $recent[] = $now;
        $failures[$key] = $recent;
        $this->saveFailures($failures, $now);

        return 'wrong';
    }

    /** Once the admin exists. */
    public function delete(): void
    {
        foreach ($this->paths->installCodes() as $file) {
            @unlink($file);
        }
        @unlink($this->paths->installFailures());
    }

    /** The code in the first line of the first file, or false. */
    private function code(): string|false
    {
        $file = $this->paths->installCodes()[0] ?? null;
        $text = $file === null ? false : @file_get_contents($file);

        return $text === false ? false : strtok($text, "\n");
    }

    private static function normalize(string|false $code): string
    {
        return $code === false ? '' : (string) preg_replace('/[^A-Z0-9]/', '', strtoupper($code));
    }

    /** @return array<string, list<int>> */
    private function failures(): array
    {
        $file = $this->paths->installFailures();
        $data = is_file($file) ? json_decode((string) file_get_contents($file), true) : null;
        if (!is_array($data)) {
            return [];
        }
        $failures = [];
        foreach ($data as $key => $times) {
            if (is_string($key) && is_array($times)) {
                $failures[$key] = array_values(array_filter($times, is_int(...)));
            }
        }

        return $failures;
    }

    /** @param array<string, list<int>> $failures */
    private function saveFailures(array $failures, int $now): void
    {
        $failures = array_filter(array_map(
            static fn(array $times): array => array_values(array_filter($times, static fn(int $at): bool => $at > $now - self::WINDOW_SECONDS)),
            $failures,
        ));
        file_put_contents($this->paths->installFailures(), json_encode($failures), LOCK_EX);
    }
}
