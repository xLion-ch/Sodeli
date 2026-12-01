<?php

declare(strict_types=1);

namespace Sodeli\Account;

/**
 * Password hashes: Argon2id where PHP has it, else bcrypt. A hash made with the other one still verifies, and
 * needsRehash() says when to replace it after a login.
 */
final class Passwords
{
    public const int MIN_LENGTH = 10;

    private ?string $dummy = null;

    /** @param array<string, int> $options password_hash()'s, which the tests make cheap */
    public function __construct(private readonly array $options = []) {}

    public function hash(#[\SensitiveParameter] string $password): string
    {
        return password_hash($password, self::algorithm(), $this->options);
    }

    public function verify(#[\SensitiveParameter] string $password, string $hash): bool
    {
        return password_verify($password, $hash);
    }

    public function needsRehash(string $hash): bool
    {
        return password_needs_rehash($hash, self::algorithm(), $this->options);
    }

    /**
     * Burns the time of one verification, so that an unknown address takes as long to refuse as a wrong password.
     */
    public function verifyNothing(#[\SensitiveParameter] string $password): void
    {
        $this->dummy ??= $this->hash(bin2hex(random_bytes(16)));
        password_verify($password, $this->dummy);
    }

    private static function algorithm(): string
    {
        return defined('PASSWORD_ARGON2ID') ? PASSWORD_ARGON2ID : PASSWORD_BCRYPT;
    }
}
