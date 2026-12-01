<?php

declare(strict_types=1);

namespace Sodeli;

/**
 * How the server sends emails (config.php's mail): from whom, and through which SMTP server, or PHP's mail() where
 * none is set. Null in Config when config.php names no sender: then the server sends none.
 */
final readonly class MailConfig
{
    public function __construct(
        public string $from,
        public string $fromName = 'Sodeli',
        /** The SMTP server's host; null for PHP's mail(). */
        public ?string $host = null,
        public int $port = 587,
        /** "tls" (STARTTLS), "ssl" (SMTPS), or "" for neither. */
        public string $encryption = 'tls',
        public string $username = '',
        #[\SensitiveParameter]
        public string $password = '',
    ) {}

    public static function fromArray(mixed $values): ?self
    {
        if (!is_array($values)) {
            return null;
        }
        $from = is_string($values['from'] ?? null) ? trim($values['from']) : '';
        if ($from === '') {
            return null;
        }
        if (filter_var($from, FILTER_VALIDATE_EMAIL) === false) {
            throw new \RuntimeException('config.php: mail.from must be an email address');
        }
        $smtp = is_array($values['smtp'] ?? null) ? $values['smtp'] : [];
        $host = is_string($smtp['host'] ?? null) ? trim($smtp['host']) : '';
        $encryption = $smtp['encryption'] ?? 'tls';
        if (!in_array($encryption, ['tls', 'ssl', ''], true)) {
            throw new \RuntimeException('config.php: mail.smtp.encryption must be "tls", "ssl" or ""');
        }

        return new self(
            from: $from,
            fromName: is_string($values['from_name'] ?? null) && trim($values['from_name']) !== '' ? trim($values['from_name']) : 'Sodeli',
            host: $host === '' ? null : $host,
            port: is_int($smtp['port'] ?? null) ? $smtp['port'] : ($encryption === 'ssl' ? 465 : 587),
            encryption: $encryption,
            username: is_string($smtp['username'] ?? null) ? $smtp['username'] : '',
            password: is_string($smtp['password'] ?? null) ? $smtp['password'] : '',
        );
    }
}
