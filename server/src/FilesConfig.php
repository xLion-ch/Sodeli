<?php

declare(strict_types=1);

namespace Sodeli;

/**
 * Files in pages (config.php's `files`): `blocks`, which of the file blocks the editor offers (blocks that pages hold
 * already still show, whatever it says), and how much they may take, in MB, null for no limit: `max_file_mb` per
 * file, `max_account_mb` for all of an account's uploads, and `max_server_mb` for every file on the server. Files in
 * the trash count until they're deleted, `trash_days` after they went into it.
 */
final readonly class FilesConfig
{
    /** Every file block the editor has, in the order it offers them. */
    public const array BLOCKS = ['image', 'video', 'audio', 'file'];

    public const int MB = 1024 * 1024;

    /** @param list<string> $blocks */
    public function __construct(
        public array $blocks = self::BLOCKS,
        public ?int $maxFileBytes = 50 * self::MB,
        public ?int $maxAccountBytes = 2048 * self::MB,
        public ?int $maxServerBytes = 10240 * self::MB,
        public int $trashDays = 30,
    ) {}

    /** From config.php's `files` array; missing or invalid values keep their defaults, and unknown blocks are left out. */
    public static function fromArray(mixed $values): self
    {
        $values = is_array($values) ? $values : [];
        $default = new self();
        $blocks = $values['blocks'] ?? null;

        return new self(
            blocks: is_array($blocks) ? array_values(array_filter(self::BLOCKS, static fn(string $block): bool => in_array($block, $blocks, true))) : self::BLOCKS,
            maxFileBytes: self::bytes($values, 'max_file_mb', $default->maxFileBytes),
            maxAccountBytes: self::bytes($values, 'max_account_mb', $default->maxAccountBytes),
            maxServerBytes: self::bytes($values, 'max_server_mb', $default->maxServerBytes),
            trashDays: is_int($values['trash_days'] ?? null) && $values['trash_days'] >= 1 && $values['trash_days'] <= 36500 ? $values['trash_days'] : $default->trashDays,
        );
    }

    /** @param array<mixed> $values */
    private static function bytes(array $values, string $key, ?int $default): ?int
    {
        if (!array_key_exists($key, $values)) {
            return $default;
        }
        $value = $values[$key];
        if ($value === null) {
            return null;
        }

        return is_int($value) && $value >= 1 && $value <= 1_000_000_000 ? $value * self::MB : $default;
    }
}
