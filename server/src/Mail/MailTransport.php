<?php

declare(strict_types=1);

namespace Sodeli\Mail;

use Sodeli\MailConfig;

/** Hands an email over to be delivered, as config.php's mail says. */
interface MailTransport
{
    /** @throws \RuntimeException when it couldn't */
    public function send(MailConfig $config, Message $message): void;
}
