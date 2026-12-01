<?php

declare(strict_types=1);

namespace Sodeli\Mail;

/** An email: to whom, its subject, and its text, plain. */
final readonly class Message
{
    public function __construct(
        public string $to,
        public string $toName,
        public string $subject,
        public string $body,
    ) {}
}
