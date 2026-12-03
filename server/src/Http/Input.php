<?php

declare(strict_types=1);

namespace Sodeli\Http;

use Psr\Http\Message\ServerRequestInterface;

/**
 * A request's JSON body, read field by field. Anything missing, of the wrong type or out of bounds is a 422 that
 * names the field, so the app can mark it.
 */
final readonly class Input
{
    /** @param array<mixed> $values */
    private function __construct(
        private ServerRequestInterface $request,
        private array $values,
        private string $prefix = '',
    ) {}

    public static function of(ServerRequestInterface $request): self
    {
        $body = $request->getParsedBody();
        if (!is_array($body)) {
            throw new ClientError($request, 400, 'invalid-body');
        }

        return new self($request, $body);
    }

    /** Trimmed, and between $min and $max characters. */
    public function string(string $field, int $max, int $min = 1): string
    {
        $value = $this->values[$field] ?? null;
        if (!is_string($value) || !mb_check_encoding($value, 'UTF-8')) {
            throw $this->invalid($field);
        }
        $value = trim($value);
        $length = mb_strlen($value);
        if ($length < $min || $length > $max) {
            throw $this->invalid($field);
        }

        return $value;
    }

    /** As string(), but null when the field is missing or empty. */
    public function optionalString(string $field, int $max): ?string
    {
        $value = $this->values[$field] ?? null;

        return $value === null || $value === '' ? null : $this->string($field, $max);
    }

    /** Untrimmed, since spaces may belong to it, and at most 1024 characters. */
    public function password(string $field, int $min = 1): string
    {
        $value = $this->values[$field] ?? null;
        if (!is_string($value) || !mb_check_encoding($value, 'UTF-8')) {
            throw $this->invalid($field);
        }
        $length = mb_strlen($value);
        if ($length < $min || $length > 1024) {
            throw $this->invalid($field);
        }

        return $value;
    }

    /** true or false, or null when the field is missing. */
    public function optionalBool(string $field): ?bool
    {
        $value = $this->values[$field] ?? null;
        if ($value !== null && !is_bool($value)) {
            throw $this->invalid($field);
        }

        return $value;
    }

    /** A whole number of at least 1, such as an id. */
    public function int(string $field): int
    {
        $value = $this->values[$field] ?? null;
        if (!is_int($value) || $value < 1) {
            throw $this->invalid($field);
        }

        return $value;
    }

    /** Whether the body has the field at all, null or not: for what a request changes only where it names it. */
    public function has(string $field): bool
    {
        return array_key_exists($field, $this->values);
    }

    /** A whole number of at least 1, or null where the field is null or missing. */
    public function nullableInt(string $field): ?int
    {
        return ($this->values[$field] ?? null) === null ? null : $this->int($field);
    }

    /** A nested object, read the same way. Its fields' errors name them as "field.inner". */
    public function object(string $field): self
    {
        $value = $this->values[$field] ?? null;
        if (!is_array($value) || array_is_list($value) && $value !== []) {
            throw $this->invalid($field);
        }

        return new self($this->request, $value, $this->prefix . $field . '.');
    }

    /** A string that may be null or missing, untrimmed, such as an encoded value. */
    public function nullableRaw(string $field, int $max): ?string
    {
        $value = $this->values[$field] ?? null;
        if ($value === null) {
            return null;
        }
        if (!is_string($value) || strlen($value) > $max) {
            throw $this->invalid($field);
        }

        return $value;
    }

    /** Lower-cased, since an address is matched without regard to case. */
    public function email(string $field): string
    {
        $value = mb_strtolower($this->string($field, 254));
        if (filter_var($value, FILTER_VALIDATE_EMAIL) === false) {
            throw $this->invalid($field);
        }

        return $value;
    }

    private function invalid(string $field): ClientError
    {
        return new ClientError($this->request, 422, 'invalid', $this->prefix . $field);
    }
}
