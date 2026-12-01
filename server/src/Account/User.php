<?php

declare(strict_types=1);

namespace Sodeli\Account;

final readonly class User
{
    public function __construct(
        public int $id,
        public string $email,
        public string $name,
        public bool $isAdmin,
        /** Whether a login needs a second factor (TwoFactor). */
        public bool $twoFactor = false,
    ) {}

    /** @param array<mixed> $row */
    public static function fromRow(array $row): self
    {
        return new self(
            id: self::int($row['id'] ?? null),
            email: self::string($row['email'] ?? null),
            name: self::string($row['name'] ?? null),
            isAdmin: (bool) ($row['is_admin'] ?? false),
            twoFactor: ($row['totp_enabled_at'] ?? null) !== null,
        );
    }

    /** @return array{id: int, email: string, name: string, isAdmin: bool, twoFactor: bool} */
    public function toJson(): array
    {
        return ['id' => $this->id, 'email' => $this->email, 'name' => $this->name, 'isAdmin' => $this->isAdmin, 'twoFactor' => $this->twoFactor];
    }

    private static function int(mixed $value): int
    {
        return is_int($value) || (is_string($value) && ctype_digit($value)) ? (int) $value : throw new \UnexpectedValueException('user row');
    }

    private static function string(mixed $value): string
    {
        return is_string($value) ? $value : throw new \UnexpectedValueException('user row');
    }
}
