<?php

declare(strict_types=1);

namespace Sodeli\Tests\Sync;

use Sodeli\Kernel;
use Sodeli\Paths;
use Sodeli\Sync\ServerWrites;
use Sodeli\Tests\DatabaseTestCase;

final class ServerWritesTest extends DatabaseTestCase
{
    private const string SPACE = 'AAAAAAAAAAAAAAAAAAAAAA';

    public function testStampsLaterThanTheRecordsAndPushesAsTheDevice(): void
    {
        $token = $this->setUpAdmin();
        // A device whose clock runs an hour ahead made the record.
        $ahead = sprintf('%015d-0000-0123456789abcdef', (int) (microtime(true) * 1000) + 3_600_000);
        $this->push($token, [['id' => 'BBBBBBBBBBBBBBBBBBBBBB', 'record' => 'row', 'type' => 'page', 'set' => ['title' => 'Before', 'position' => 'V'], 'hlc' => $ahead]]);
        $this->pdo->exec("INSERT INTO devices (user_id, kind, name, token_hash, created_at, last_seen_at) VALUES (1, 'caldav', 'iPhone', REPEAT('c', 64), UTC_TIMESTAMP(), UTC_TIMESTAMP())");
        $device = $this->column("SELECT id FROM devices WHERE kind = 'caldav'")[0];
        self::assertIsNumeric($device);
        $device = (int) $device;

        $this->writes()->write(self::SPACE, 1, $device, [
            ['record' => 'row', 'type' => 'page', 'set' => ['title' => 'After']],
            ['record' => 'new', 'type' => 'page', 'set' => ['title' => 'New', 'v_due' => ['start' => '2026-12-01', 'end' => null]]],
        ]);

        $pulled = self::json($this->request('GET', '/api/spaces/' . self::SPACE . '/changes?after=1', ['Authorization' => "Bearer {$token}"]));
        self::assertIsArray($pulled['changes']);
        self::assertCount(2, $pulled['changes']);
        [$first, $second] = $pulled['changes'];
        self::assertIsArray($first);
        self::assertIsArray($second);
        self::assertIsString($first['hlc']);
        self::assertIsString($second['hlc']);
        self::assertGreaterThan($ahead, $first['hlc']);
        self::assertGreaterThan($first['hlc'], $second['hlc']);
        self::assertIsString($first['id']);
        self::assertMatchesRegularExpression('/^[A-Za-z0-9_-]{22}$/', $first['id']);
        self::assertIsArray($second['set']);
        self::assertSame(['start' => '2026-12-01', 'end' => null], $second['set']['v_due'] ?? null);
        self::assertSame(['{"title":"After","position":"V"}'], $this->column("SELECT fields FROM records WHERE id = 'row'"));
        self::assertEquals([$device, $device], $this->column("SELECT device_id FROM changes WHERE record_id IN ('row', 'new') AND seq > 1"));
    }

    public function testTicksAsTheAppsClocksDo(): void
    {
        self::assertSame('000000000001000-0000-00000000000000aa', ServerWrites::tick(null, '00000000000000aa', 1000));
        self::assertSame('000000000002000-0000-00000000000000aa', ServerWrites::tick('000000000001000-0005-0000000000000001', '00000000000000aa', 2000));
        self::assertSame('000000000001000-0006-00000000000000aa', ServerWrites::tick('000000000001000-0005-0000000000000001', '00000000000000aa', 900));
        self::assertSame('000000000001000-000a-00000000000000aa', ServerWrites::tick('000000000001000-0009-0000000000000001', '00000000000000aa', 900));
        self::assertSame('000000000001001-0000-00000000000000aa', ServerWrites::tick('000000000001000-zzzz-0000000000000001', '00000000000000aa', 900));
    }

    /** @param list<array<string, mixed>> $changes */
    private function push(string $token, array $changes): void
    {
        $response = $this->request('POST', '/api/spaces/' . self::SPACE . '/changes', ['Authorization' => "Bearer {$token}"], ['changes' => $changes]);
        self::assertSame(200, $response->getStatusCode(), (string) $response->getBody());
    }

    private function writes(): ServerWrites
    {
        $writes = Kernel::create($this->config(), new Paths($this->root), $this->definitions())->getContainer()->get(ServerWrites::class);
        self::assertInstanceOf(ServerWrites::class, $writes);

        return $writes;
    }
}
