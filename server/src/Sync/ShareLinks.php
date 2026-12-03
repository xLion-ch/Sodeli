<?php

declare(strict_types=1);

namespace Sodeli\Sync;

use Sodeli\Account\Tokens;

/**
 * Links to a page: whoever has one sees the page and its subpages (SharedPages), without an account, and edits them
 * too where the link is editable, as its maker. The owners and editors of its space make them, and revoke them. Only a
 * token's SHA-256 is kept.
 *
 * A link lasts while its maker is a member of its space: one who leaves, or is taken out, takes their links along
 * (Spaces::removeMember()), and a link whose maker isn't a member leads nowhere, nor is it listed.
 *
 * A link may end at a time, after which it leads nowhere but stays listed, to extend; and it may ask for a password
 * first, kept hashed: whoever types it gets an unlock token for UNLOCK_SECONDS, or until the link ends, kept as its
 * SHA-256. A new password, or none, ends every unlock, and so does revoking the link.
 */
final readonly class ShareLinks
{
    /** How long a password's unlock lasts. */
    public const int UNLOCK_SECONDS = 30 * 24 * 60 * 60;

    public function __construct(private \PDO $pdo) {}

    /**
     * @param int|null    $expiresAt    when it ends, in milliseconds since 1970; null for never
     * @param string|null $passwordHash Passwords::hash() of the password it asks for; null for none
     *
     * @return array{id: int, token: string} the new link's id, and its token, which is shown this once
     */
    public function create(string $spaceId, string $pageId, int $userId, bool $editable = false, ?int $expiresAt = null, ?string $passwordHash = null): array
    {
        $token = Tokens::create();
        $this->pdo
            ->prepare(
                'INSERT INTO share_links (token_hash, space_id, page_id, created_by, created_at, editable, expires_at, password_hash)'
                . ' VALUES (?, ?, ?, ?, UTC_TIMESTAMP(), ?, ?, ?)',
            )
            ->execute([Tokens::hash($token), $spaceId, $pageId, $userId, $editable ? 1 : 0, self::datetime($expiresAt), $passwordHash]);

        return ['id' => (int) $this->pdo->lastInsertId(), 'token' => $token];
    }

    /**
     * Changes a link's end (null for never) and its password (a Passwords::hash(), or null for none), each where
     * given. A password changed or removed ends every unlock.
     *
     * @param array{expiresAt?: int|null, passwordHash?: string|null} $changes
     *
     * @return bool whether the space had that link
     */
    public function update(string $spaceId, int $id, array $changes): bool
    {
        $statement = $this->pdo->prepare('SELECT 1 FROM share_links WHERE space_id = ? AND id = ?');
        $statement->execute([$spaceId, $id]);
        if ($statement->fetchColumn() === false) {
            return false;
        }
        if (array_key_exists('expiresAt', $changes)) {
            $this->pdo->prepare('UPDATE share_links SET expires_at = ? WHERE id = ?')->execute([self::datetime($changes['expiresAt']), $id]);
        }
        if (array_key_exists('passwordHash', $changes)) {
            $this->pdo->prepare('UPDATE share_links SET password_hash = ? WHERE id = ?')->execute([$changes['passwordHash'], $id]);
            $this->pdo->prepare('DELETE FROM share_link_unlocks WHERE link_id = ?')->execute([$id]);
        }

        return true;
    }

    /**
     * An unlock token for a link with a password, which its password was typed for: until UNLOCK_SECONDS from now,
     * or the link's end if that's sooner.
     *
     * @return array{token: string, expiresAt: string}
     */
    public function unlock(int $linkId, ?string $linkExpiresAt): array
    {
        $this->pdo->prepare('DELETE FROM share_link_unlocks WHERE link_id = ? AND expires_at <= UTC_TIMESTAMP()')->execute([$linkId]);
        $token = Tokens::create();
        $statement = $this->pdo->prepare('SELECT DATE_ADD(UTC_TIMESTAMP(), INTERVAL ? SECOND)');
        $statement->execute([self::UNLOCK_SECONDS]);
        $until = (string) $statement->fetchColumn();
        if ($linkExpiresAt !== null && $linkExpiresAt < $until) {
            $until = $linkExpiresAt;
        }
        $this->pdo
            ->prepare('INSERT INTO share_link_unlocks (link_id, token_hash, created_at, expires_at) VALUES (?, ?, UTC_TIMESTAMP(), ?)')
            ->execute([$linkId, Tokens::hash($token), $until]);

        return ['token' => $token, 'expiresAt' => Tokens::isoTime($until)];
    }

    /** Whether an unlock token opens that link now. */
    public function isUnlocked(int $linkId, #[\SensitiveParameter] ?string $token): bool
    {
        if ($token === null || !Tokens::isWellFormed($token)) {
            return false;
        }
        $statement = $this->pdo->prepare('SELECT 1 FROM share_link_unlocks WHERE link_id = ? AND token_hash = ? AND expires_at > UTC_TIMESTAMP()');
        $statement->execute([$linkId, Tokens::hash($token)]);

        return $statement->fetchColumn() !== false;
    }

    /**
     * A page's links, newest first, those that ended too.
     *
     * @return list<array{id: int, createdAt: string, createdBy: string|null, editable: bool, expiresAt: string|null, protected: bool}>
     */
    public function forPage(string $spaceId, string $pageId): array
    {
        $statement = $this->pdo->prepare(
            'SELECT l.id, l.created_at, l.editable, l.expires_at, l.password_hash IS NOT NULL AS protected, u.name FROM share_links l JOIN users u ON u.id = l.created_by'
            . ' JOIN space_members m ON m.space_id = l.space_id AND m.user_id = l.created_by'
            . ' WHERE l.space_id = ? AND l.page_id = ? ORDER BY l.id DESC',
        );
        $statement->execute([$spaceId, $pageId]);
        $links = [];
        foreach ($statement->fetchAll() as $row) {
            assert(is_array($row) && is_numeric($row['id']) && is_string($row['created_at']));
            $links[] = [
                'id' => (int) $row['id'],
                'createdAt' => Tokens::isoTime($row['created_at']),
                'createdBy' => is_string($row['name']) ? $row['name'] : null,
                'editable' => is_numeric($row['editable']) && (int) $row['editable'] === 1,
                'expiresAt' => is_string($row['expires_at']) ? Tokens::isoTime($row['expires_at']) : null,
                'protected' => is_numeric($row['protected']) && (int) $row['protected'] === 1,
            ];
        }

        return $links;
    }

    /** @return list<string> the pages of the space that have a link, each once, by id; links that ended too, which may be extended */
    public function linkedPages(string $spaceId): array
    {
        $statement = $this->pdo->prepare(
            'SELECT DISTINCT l.page_id FROM share_links l JOIN space_members m ON m.space_id = l.space_id AND m.user_id = l.created_by'
            . ' WHERE l.space_id = ? ORDER BY l.page_id',
        );
        $statement->execute([$spaceId]);

        return array_values(array_filter($statement->fetchAll(\PDO::FETCH_COLUMN), is_string(...)));
    }

    /** @return bool whether the space had that link */
    public function delete(string $spaceId, int $id): bool
    {
        $statement = $this->pdo->prepare('DELETE FROM share_links WHERE space_id = ? AND id = ?');
        $statement->execute([$spaceId, $id]);

        return $statement->rowCount() === 1;
    }

    /**
     * The link a token leads to, unless it ended: its id, its page, whether it edits, who made it (null once their
     * account is gone), when it ends (a DATETIME, or null), and its password's hash (or null).
     *
     * @return array{id: int, space: string, page: string, editable: bool, createdBy: int|null, expiresAt: string|null, passwordHash: string|null}|null
     */
    public function find(#[\SensitiveParameter] string $token): ?array
    {
        if (!Tokens::isWellFormed($token)) {
            return null;
        }
        $statement = $this->pdo->prepare(
            'SELECT l.id, l.space_id, l.page_id, l.editable, l.created_by, l.expires_at, l.password_hash FROM share_links l'
            . ' JOIN space_members m ON m.space_id = l.space_id AND m.user_id = l.created_by'
            . ' WHERE l.token_hash = ? AND (l.expires_at IS NULL OR l.expires_at > UTC_TIMESTAMP())',
        );
        $statement->execute([Tokens::hash($token)]);
        $row = $statement->fetch();
        if (!is_array($row) || !is_string($row['space_id']) || !is_string($row['page_id'])) {
            return null;
        }

        return [
            'id' => is_numeric($row['id']) ? (int) $row['id'] : 0,
            'space' => $row['space_id'],
            'page' => $row['page_id'],
            'editable' => is_numeric($row['editable']) && (int) $row['editable'] === 1,
            'createdBy' => is_numeric($row['created_by']) ? (int) $row['created_by'] : null,
            'expiresAt' => is_string($row['expires_at']) ? $row['expires_at'] : null,
            'passwordHash' => is_string($row['password_hash']) ? $row['password_hash'] : null,
        ];
    }

    /** A time in milliseconds since 1970 as a DATETIME, which is UTC; null as null. */
    private static function datetime(?int $milliseconds): ?string
    {
        return $milliseconds === null ? null : gmdate('Y-m-d H:i:s', intdiv($milliseconds, 1000));
    }
}
