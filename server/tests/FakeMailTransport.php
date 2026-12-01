<?php

declare(strict_types=1);

namespace Sodeli\Tests;

use Sodeli\Mail\MailTransport;
use Sodeli\Mail\Message;
use Sodeli\MailConfig;

/** Keeps the emails it's handed instead of sending them, or fails while `failing`. */
final class FakeMailTransport implements MailTransport
{
    /** @var list<Message> */
    public array $sent = [];

    public bool $failing = false;

    public function send(MailConfig $config, Message $message): void
    {
        if ($this->failing) {
            throw new \RuntimeException('SMTP connect() failed.');
        }
        $this->sent[] = $message;
    }
}
