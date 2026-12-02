<?php

declare(strict_types=1);

namespace Sodeli\Install;

/** Why the installer can't go on: a code the app translates, and what the server said, which the app shows too. */
final class InstallError extends \RuntimeException
{
    public function __construct(
        public readonly string $error,
        public readonly string $detail = '',
    ) {
        parent::__construct($detail === '' ? $error : "{$error}: {$detail}");
    }
}
