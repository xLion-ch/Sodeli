<?php

declare(strict_types=1);

namespace Sodeli\Http;

use Psr\Http\Message\ServerRequestInterface;
use Sodeli\Sync\ShareLinks;

/**
 * Who may use a link (SharedAction, SharedChangesAction): anyone who has it, unless it asks for a password, then only
 * with the unlock token that typing it gave (SharedUnlockAction), in the header UNLOCK_HEADER.
 *
 * 404 "not-found" for a link that was revoked, ended or never was; 403 "locked" for one that asks for its password.
 * Not 401, which tells the app its own device was logged out.
 */
final readonly class LinkAccess
{
    public const string UNLOCK_HEADER = 'X-Link-Unlock';

    public function __construct(private ShareLinks $links) {}

    /** @return array{id: int, space: string, page: string, editable: bool, createdBy: int|null, expiresAt: string|null, passwordHash: string|null} */
    public function open(ServerRequestInterface $request, #[\SensitiveParameter] string $token): array
    {
        $link = $this->links->find($token) ?? throw new ClientError($request, 404, 'not-found');
        if ($link['passwordHash'] !== null && !$this->links->isUnlocked($link['id'], $request->getHeaderLine(self::UNLOCK_HEADER) ?: null)) {
            throw new ClientError($request, 403, 'locked');
        }

        return $link;
    }
}
