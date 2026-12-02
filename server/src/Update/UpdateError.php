<?php

declare(strict_types=1);

namespace Sodeli\Update;

/**
 * Why an update can't go on: a stable code the app translates, such as "unreachable", "signature", "checksum",
 * "php" or "migration", and a detail for the log.
 */
final class UpdateError extends \RuntimeException
{
    public function __construct(
        public readonly string $error,
        public readonly string $detail = '',
    ) {
        parent::__construct($detail === '' ? $error : "{$error}: {$detail}");
    }
}
