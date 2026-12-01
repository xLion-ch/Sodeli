<?php

declare(strict_types=1);

namespace Sodeli\Mail;

use Sodeli\Config;

/**
 * Sends the server's emails, while config.php's mail names a sender. An email that can't be sent is logged, never an
 * error of the request that sent it: what it tells is in the app too.
 */
final readonly class Mailer
{
    public function __construct(
        private Config $config,
        private MailTransport $transport,
    ) {}

    public function enabled(): bool
    {
        return $this->config->mail !== null;
    }

    /** @return bool whether it was handed over to be delivered */
    public function send(Message $message): bool
    {
        if ($this->config->mail === null) {
            return false;
        }
        try {
            $this->transport->send($this->config->mail, $message);

            return true;
        } catch (\RuntimeException $exception) {
            error_log("Sodeli: an email couldn't be sent: {$exception->getMessage()}");

            return false;
        }
    }
}
