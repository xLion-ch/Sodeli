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
 */
final readonly class ShareLinks
{
    public function __construct(private \PDO $pdo) {}

    /** @return array{id: int, token: string} the new link's id, and its token, which is shown this once */
    public function create(string $spaceId, string $pageId, int $userId, bool $editable = false): array
    {
        $token = Tokens::create();
        $this->pdo
            ->prepare('INSERT INTO share_links (token_hash, space_id, page_id, created_by, created_at, editable) VALUES (?, ?, ?, ?, UTC_TIMESTAMP(), ?)')
            ->execute([Tokens::hash($token), $spaceId, $pageId, $userId, $editable ? 1 : 0]);

        return ['id' => (int) $this->pdo->lastInsertId(), 'token' => $token];
    }

    /** @return list<array{id: int, createdAt: string, createdBy: string|null, editable: bool}> a page's links, newest first */
    public function forPage(string $spaceId, string $pageId): array
    {
        $statement = $this->pdo->prepare(
            'SELECT l.id, l.created_at, l.editable, u.name FROM share_links l JOIN users u ON u.id = l.created_by'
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
            ];
        }

        return $links;
    }

    /** @return list<string> the pages of the space that have a link, each once, by id */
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
     * The page a token leads to, whether the link edits, and who made it (null once their account is gone).
     *
     * @return array{space: string, page: string, editable: bool, createdBy: int|null}|null
     */
    public function find(#[\SensitiveParameter] string $token): ?array
    {
        if (!Tokens::isWellFormed($token)) {
            return null;
        }
        $statement = $this->pdo->prepare(
            'SELECT l.space_id, l.page_id, l.editable, l.created_by FROM share_links l'
            . ' JOIN space_members m ON m.space_id = l.space_id AND m.user_id = l.created_by WHERE l.token_hash = ?',
        );
        $statement->execute([Tokens::hash($token)]);
        $row = $statement->fetch();
        if (!is_array($row) || !is_string($row['space_id']) || !is_string($row['page_id'])) {
            return null;
        }

        return [
            'space' => $row['space_id'],
            'page' => $row['page_id'],
            'editable' => is_numeric($row['editable']) && (int) $row['editable'] === 1,
            'createdBy' => is_numeric($row['created_by']) ? (int) $row['created_by'] : null,
        ];
    }
}
