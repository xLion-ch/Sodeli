<?php

declare(strict_types=1);

namespace Sodeli\Http\Action\Install;

use Psr\Http\Message\ServerRequestInterface;
use Sodeli\DatabaseConfig;
use Sodeli\Http\ClientError;
use Sodeli\Http\Input;
use Sodeli\MailConfig;

/** What the installer sends: the database's access, and how emails go. Each field at fault is a 422 that names it. */
final class InstallInput
{
    /** {database: {host, port, name, user, password}} */
    public static function database(ServerRequestInterface $request, Input $input): DatabaseConfig
    {
        $database = $input->object('database');
        $body = $request->getParsedBody();
        $port = is_array($body) && is_array($body['database'] ?? null) ? ($body['database']['port'] ?? null) : null;
        if (!is_int($port) || $port < 1 || $port > 65535) {
            throw new ClientError($request, 422, 'invalid', 'database.port');
        }

        return new DatabaseConfig(
            host: $database->string('host', 255),
            port: $port,
            name: $database->string('name', 64),
            user: $database->string('user', 128),
            password: $database->password('password', 0),
        );
    }

    /** {mail: {from, fromName, host, port, encryption, username, password}}, or null for no emails. */
    public static function mail(ServerRequestInterface $request, Input $input): ?MailConfig
    {
        $body = $request->getParsedBody();
        $raw = is_array($body) ? ($body['mail'] ?? null) : null;
        if ($raw === null) {
            return null;
        }
        $mail = $input->object('mail');
        $raw = is_array($raw) ? $raw : [];
        $port = $raw['port'] ?? null;
        if (!is_int($port) || $port < 1 || $port > 65535) {
            throw new ClientError($request, 422, 'invalid', 'mail.port');
        }
        $encryption = $raw['encryption'] ?? null;
        if (!in_array($encryption, ['tls', 'ssl', ''], true)) {
            throw new ClientError($request, 422, 'invalid', 'mail.encryption');
        }

        return new MailConfig(
            from: $mail->email('from'),
            fromName: $mail->optionalString('fromName', 100) ?? 'Sodeli',
            host: $mail->optionalString('host', 255),
            port: $port,
            encryption: $encryption,
            username: $mail->optionalString('username', 255) ?? '',
            password: $mail->nullableRaw('password', 1024) ?? '',
        );
    }
}
