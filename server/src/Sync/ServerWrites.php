<?php

declare(strict_types=1);

namespace Sodeli\Sync;

use Sodeli\Account\Tokens;

/**
 * Changes the server makes itself, as a device would: for a row edited or made in a calendar app (CalDav\). Each is a
 * change with a random id and a hybrid logical clock stamp (app/src/store/hlc.ts) later than every stamp its record
 * has and than the ones before it, so that it wins over what it was made from; it goes through Pushes as a device's
 * push does, by the calendar password's device, and devices pull it like any other.
 */
final readonly class ServerWrites
{
    private const int COUNTER_MAX = 36 ** 4 - 1;

    public function __construct(
        private \PDO $pdo,
        private Pushes $pushes,
    ) {}

    /** A new record's id, as app/src/store/ids.ts makes them: 16 random bytes as base64url. */
    public static function newId(): string
    {
        return substr(Tokens::create(), 0, 22);
    }

    /**
     * Writes fields of records of a space, in order, each as a change of its own.
     *
     * @param list<array{record: string, type: string, set: array<string, mixed>}> $writes
     */
    public function write(string $spaceId, int $userId, int $deviceId, array $writes): void
    {
        if ($writes === []) {
            return;
        }
        $node = bin2hex(random_bytes(8));
        $clock = null;
        $latest = $this->latestStamps($spaceId, array_values(array_unique(array_column($writes, 'record'))));
        $changes = [];
        foreach ($writes as $write) {
            $last = $latest[$write['record']] ?? null;
            if ($last !== null && ($clock === null || strcmp($last, $clock) > 0)) {
                $clock = $last;
            }
            $clock = self::tick($clock, $node, (int) floor(microtime(true) * 1000));
            $changes[] = new Change(self::newId(), $write['record'], $write['type'], $write['set'], $clock);
        }
        foreach (array_chunk($changes, Changes::PAGE) as $page) {
            $this->pushes->push($spaceId, $userId, $deviceId, $page);
        }
    }

    /**
     * The stamp after `$last` (null for none) at wall time `$now`, as hlc.ts's tick(): the wall time if it's later,
     * else the next counter at `$last`'s, whatever its node.
     */
    public static function tick(?string $last, string $node, int $now): string
    {
        if ($last === null || preg_match(Change::STAMP, $last) !== 1) {
            return self::format($now, 0, $node);
        }
        [$wall, $counter] = explode('-', $last);
        $wall = (int) $wall;
        $counter = (int) base_convert($counter, 36, 10);
        if ($now > $wall) {
            return self::format($now, 0, $node);
        }

        return $counter < self::COUNTER_MAX ? self::format($wall, $counter + 1, $node) : self::format($wall + 1, 0, $node);
    }

    private static function format(int $wall, int $counter, string $node): string
    {
        return sprintf('%015d-%s-%s', $wall, str_pad(base_convert((string) $counter, 10, 36), 4, '0', STR_PAD_LEFT), $node);
    }

    /**
     * @param list<string> $records
     *
     * @return array<string, string> each record's latest stamp, of those that exist
     */
    private function latestStamps(string $spaceId, array $records): array
    {
        $statement = $this->pdo->prepare(
            'SELECT id, stamps FROM records WHERE space_id = ? AND id IN (' . implode(', ', array_fill(0, count($records), '?')) . ')',
        );
        $statement->execute([$spaceId, ...$records]);
        $latest = [];
        foreach ($statement->fetchAll() as $row) {
            assert(is_array($row) && is_string($row['id']) && is_string($row['stamps']));
            $stamps = json_decode($row['stamps'], true);
            foreach (is_array($stamps) ? $stamps : [] as $stamp) {
                if (is_string($stamp) && (!isset($latest[$row['id']]) || strcmp($stamp, $latest[$row['id']]) > 0)) {
                    $latest[$row['id']] = $stamp;
                }
            }
        }

        return $latest;
    }
}
