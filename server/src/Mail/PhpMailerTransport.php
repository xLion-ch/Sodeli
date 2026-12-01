<?php

declare(strict_types=1);

namespace Sodeli\Mail;

use PHPMailer\PHPMailer\Exception;
use PHPMailer\PHPMailer\PHPMailer;
use Sodeli\MailConfig;

/** Emails through PHPMailer: to the SMTP server config.php names, or by PHP's mail() where it names none. */
final readonly class PhpMailerTransport implements MailTransport
{
    /** Seconds to wait for the SMTP server, which a request waits for too. */
    private const int TIMEOUT = 15;

    public function send(MailConfig $config, Message $message): void
    {
        $mail = new PHPMailer(true);
        try {
            $mail->CharSet = PHPMailer::CHARSET_UTF8;
            // No "X-Mailer: PHPMailer …" header.
            $mail->XMailer = ' ';
            if ($config->host === null) {
                $mail->isMail();
            } else {
                $mail->isSMTP();
                $mail->Host = $config->host;
                $mail->Port = $config->port;
                $mail->Timeout = self::TIMEOUT;
                $mail->SMTPSecure = $config->encryption;
                // Without encryption set, none at all, not STARTTLS whenever the server offers it.
                $mail->SMTPAutoTLS = $config->encryption !== '';
                $mail->SMTPAuth = $config->username !== '';
                $mail->Username = $config->username;
                $mail->Password = $config->password;
            }
            $mail->setFrom($config->from, $config->fromName);
            $mail->addAddress($message->to, $message->toName);
            $mail->isHTML(false);
            $mail->Subject = $message->subject;
            $mail->Body = $message->body;
            $mail->send();
        } catch (Exception $exception) {
            throw new \RuntimeException($exception->getMessage(), 0, $exception);
        }
    }
}
