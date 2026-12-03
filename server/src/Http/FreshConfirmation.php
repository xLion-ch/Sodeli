<?php

declare(strict_types=1);

namespace Sodeli\Http;

use Psr\Http\Message\ServerRequestInterface;
use Sodeli\Http\Middleware\AuthenticateMiddleware;

/**
 * A fresh confirmation, for what a device left logged in, or its stolen token, mustn't be enough for: the admin's
 * backup of the whole server, reset links, and removing accounts. A device has one for SECONDS after its user
 * confirmed it's them (ConfirmAction: their password or a passkey), and each request that uses it makes it last
 * SECONDS more, so a backup of many requests runs through. Else 403 "confirm-needed", after which the app asks and
 * tries again.
 */
final readonly class FreshConfirmation
{
    public const int SECONDS = 15 * 60;

    public function __construct(private \PDO $pdo) {}

    public function grant(int $deviceId): void
    {
        $this->pdo
            ->prepare('UPDATE devices SET confirmed_until = UTC_TIMESTAMP() + INTERVAL ? SECOND WHERE id = ?')
            ->execute([self::SECONDS, $deviceId]);
    }

    /** @throws ClientError 403 "confirm-needed" */
    public function require(ServerRequestInterface $request): void
    {
        $deviceId = AuthenticateMiddleware::deviceId($request);
        $statement = $this->pdo->prepare('SELECT COUNT(*) FROM devices WHERE id = ? AND confirmed_until > UTC_TIMESTAMP()');
        $statement->execute([$deviceId]);
        if ((int) $statement->fetchColumn() !== 1) {
            throw new ClientError($request, 403, 'confirm-needed');
        }
        $this->grant($deviceId);
    }
}
