<?php

declare(strict_types=1);

namespace Sodeli\Account;

/** An attempt Throttle counted: it stays counted as a failure unless it succeeded(). */
final class Attempt
{
    /** @param list<int> $ids its rows in the throttle table */
    public function __construct(
        private readonly \PDO $pdo,
        private array $ids,
    ) {}

    /** It didn't fail: it no longer counts. */
    public function succeeded(): void
    {
        if ($this->ids === []) {
            return;
        }
        $this->pdo
            ->prepare('DELETE FROM throttle WHERE id IN (' . implode(', ', array_fill(0, count($this->ids), '?')) . ')')
            ->execute($this->ids);
        $this->ids = [];
    }
}
