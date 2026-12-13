<?php

declare(strict_types=1);

namespace Sodeli\Tests;

use Sodeli\Sync\Changes;

final class ChangesTest extends DatabaseTestCase
{
    private string $token;

    private string $space;

    protected function setUp(): void
    {
        parent::setUp();
        $this->token = $this->setUpAdmin();
        $spaces = self::json($this->request('GET', '/api/spaces', $this->auth()))['spaces'];
        self::assertIsArray($spaces);
        self::assertIsArray($spaces[0]);
        self::assertIsString($spaces[0]['id']);
        $this->space = $spaces[0]['id'];
    }

    public function testPushesChangesAndPullsThemInOrder(): void
    {
        $push = $this->push($this->space, [
            self::change('c1', 'r1', 1, '{"text":"Hello","props":{},"list":[]}'),
            self::change('c2', 'r2', 2, '{"text":"World"}'),
        ]);

        self::assertSame(200, $push->getStatusCode(), (string) $push->getBody());
        self::assertSame(2, self::json($push)['stored']);
        self::assertIsInt(self::json($push)['now']);

        $pull = $this->request('GET', "/api/spaces/{$this->space}/changes?after=0", $this->auth());

        self::assertSame(200, $pull->getStatusCode());
        $body = self::json($pull);
        self::assertFalse($body['more']);
        self::assertIsInt($body['cursor']);
        self::assertIsArray($body['changes']);
        self::assertSame([self::id('c1'), self::id('c2')], array_column($body['changes'], 'id'));
        // Empty objects stay objects, and lists lists.
        self::assertStringContainsString('"set":{"text":"Hello","props":{},"list":[]}', (string) $pull->getBody());

        $after = self::json($this->request('GET', "/api/spaces/{$this->space}/changes?after={$body['cursor']}", $this->auth()));
        self::assertSame([], $after['changes']);
        self::assertSame($body['cursor'], $after['cursor']);
    }

    public function testStoresAChangeOnceHoweverOftenItsSent(): void
    {
        $change = self::change('c1', 'r1', 1, '{"text":"a"}');

        self::assertSame(1, self::json($this->push($this->space, [$change, $change]))['stored']);
        self::assertSame(1, self::json($this->push($this->space, [$change, self::change('c2', 'r1', 2, '{"text":"b"}')]))['stored']);
        self::assertSame([2], $this->column('SELECT COUNT(*) FROM changes'));
    }

    public function testKeepsEachRecordsLatestFieldsWhateverOrderChangesArriveIn(): void
    {
        $this->push($this->space, [self::change('c3', 'r1', 3, '{"text":"latest"}')]);
        $this->push($this->space, [self::change('c1', 'r1', 1, '{"text":"oldest","position":"V"}')]);
        $this->push($this->space, [self::change('c2', 'r1', 2, '{"position":"k"}')]);

        $row = $this->pdo->query("SELECT type, fields FROM records WHERE id = 'r1'");
        self::assertNotFalse($row);
        self::assertSame(['type' => 'block', 'fields' => '{"text":"latest","position":"k"}'], $row->fetch(\PDO::FETCH_ASSOC));
    }

    public function testPullsInBoundedPages(): void
    {
        $changes = [];
        for ($i = 1; $i <= 5; $i++) {
            $changes[] = self::change("c{$i}", "r{$i}", $i, '{"text":"x"}');
        }
        $this->push($this->space, $changes);
        $log = new Changes($this->pdo);

        $first = $log->since($this->space, 0, 2);
        $second = $log->since($this->space, $first['cursor'], 2);
        $third = $log->since($this->space, $second['cursor'], 2);

        self::assertTrue($first['more']);
        self::assertTrue($second['more']);
        self::assertFalse($third['more']);
        self::assertSame(
            array_map(self::id(...), ['c1', 'c2', 'c3', 'c4', 'c5']),
            array_column([...$first['changes'], ...$second['changes'], ...$third['changes']], 'id'),
        );
    }

    public function testStartsANewDeviceFromTheRecordsAsTheyAreNow(): void
    {
        $this->push($this->space, [
            self::change('c1', 'r1', 1, '{"text":"old","position":"V"}'),
            self::change('c2', 'r1', 2, '{"text":"new"}'),
            self::change('c3', 'r2', 3, '{"text":"other","props":{}}'),
        ]);

        $response = $this->request('GET', "/api/spaces/{$this->space}/records", $this->auth());

        self::assertSame(200, $response->getStatusCode());
        $body = self::json($response);
        self::assertSame(3, $body['cursor']);
        self::assertNull($body['next']);
        self::assertIsArray($body['records']);
        self::assertSame(['r1', 'r2'], array_column($body['records'], 'id'));
        self::assertStringContainsString(
            '{"id":"r1","type":"block","fields":{"text":"new","position":"V"},"stamps":{"text":"' . self::stamp(2) . '","position":"' . self::stamp(1) . '"}}',
            (string) $response->getBody(),
        );
        self::assertStringContainsString('"props":{}', (string) $response->getBody());
        self::assertSame(404, $this->request('GET', '/api/spaces/' . str_repeat('t', 22) . '/records', $this->auth())->getStatusCode());
    }

    public function testPagesThroughRecordsById(): void
    {
        $this->push($this->space, [self::change('c1', 'a', 1, '{"n":1}'), self::change('c2', 'b', 2, '{"n":2}'), self::change('c3', 'c', 3, '{"n":3}')]);
        $log = new Changes($this->pdo);

        $first = $log->records($this->space, '', 2);
        $second = $log->records($this->space, (string) $first['next'], 2);

        self::assertSame(['a', 'b'], array_column($first['records'], 'id'));
        self::assertSame('b', $first['next']);
        self::assertSame(['c'], array_column($second['records'], 'id'));
        self::assertNull($second['next']);
    }

    public function testMakesASpaceADeviceCreatedOffline(): void
    {
        $space = str_repeat('n', 22);

        self::assertSame(200, $this->push($space, [self::change('c1', $space, 1, '{"name":"Family"}', 'space')])->getStatusCode());

        $spaces = self::json($this->request('GET', '/api/spaces', $this->auth()))['spaces'];
        self::assertIsArray($spaces);
        self::assertContains(['id' => $space, 'role' => 'owner', 'personal' => false], $spaces);
    }

    public function testKeepsOthersOutOfASpace(): void
    {
        $this->pdo->exec("INSERT INTO users (email, name, password_hash, created_at) VALUES ('other@example.com', 'Other', 'x', UTC_TIMESTAMP())");
        $theirs = str_repeat('t', 22);
        $this->pdo->exec("INSERT INTO spaces (id, created_at) VALUES ('{$theirs}', UTC_TIMESTAMP())");
        $this->pdo->exec("INSERT INTO space_members (space_id, user_id, role, created_at) VALUES ('{$theirs}', 2, 'owner', UTC_TIMESTAMP())");

        self::assertSame(404, $this->push($theirs, [self::change('c1', 'r1', 1, '{"text":"x"}')])->getStatusCode());
        self::assertSame(404, $this->request('GET', "/api/spaces/{$theirs}/changes", $this->auth())->getStatusCode());
        self::assertSame([0], $this->column('SELECT COUNT(*) FROM changes'));
    }

    public function testRefusesAReadersPush(): void
    {
        $shared = str_repeat('r', 22);
        $this->pdo->exec("INSERT INTO spaces (id, created_at) VALUES ('{$shared}', UTC_TIMESTAMP())");
        $this->pdo->exec("INSERT INTO space_members (space_id, user_id, role, created_at) VALUES ('{$shared}', 1, 'reader', UTC_TIMESTAMP())");

        $response = $this->push($shared, [self::change('c1', 'r1', 1, '{"text":"x"}')]);

        self::assertSame(403, $response->getStatusCode());
        self::assertSame('read-only', self::json($response)['error']);
        self::assertSame(200, $this->request('GET', "/api/spaces/{$shared}/changes", $this->auth())->getStatusCode());
    }

    public function testLetsOnlyOwnersRenameASpace(): void
    {
        $shared = str_repeat('e', 22);
        $this->pdo->exec("INSERT INTO spaces (id, created_at) VALUES ('{$shared}', UTC_TIMESTAMP())");
        $this->pdo->exec("INSERT INTO space_members (space_id, user_id, role, created_at) VALUES ('{$shared}', 1, 'editor', UTC_TIMESTAMP())");

        $this->pdo->exec("INSERT INTO records (space_id, id, type, fields, stamps, updated_seq) VALUES ('{$shared}', '{$shared}', 'space', '{\"name\":\"Family\"}', '{\"name\":\"000000000000001-0000-0000000000000001\"}', 1)");

        $rename = $this->push($shared, [self::change('c1', $shared, 1, '{"name":"Mine now"}', 'space')]);
        // The same, named as another type: the record stays a space's, which merging would change.
        $disguised = $this->push($shared, [self::change('c2', $shared, 2, '{"name":"Mine now"}', 'page')]);
        $edit = $this->push($shared, [self::change('c3', 'r1', 3, '{"text":"x"}')]);

        self::assertSame(403, $rename->getStatusCode());
        self::assertSame('not-owner', self::json($rename)['error']);
        self::assertSame(403, $disguised->getStatusCode());
        self::assertSame('not-owner', self::json($disguised)['error']);
        self::assertSame(['{"name":"Family"}'], $this->column("SELECT fields FROM records WHERE id = '{$shared}'"));
        self::assertSame(200, $edit->getStatusCode());
    }

    public function testTakesFieldsNamedAfterRecordIds(): void
    {
        // A database row's cell: "v_" and the property's id, which may hold "-" and "_".
        $response = $this->push($this->space, [self::change('c1', 'r1', 1, '{"v_a-B_c":1}', 'page')]);

        self::assertSame(200, $response->getStatusCode(), (string) $response->getBody());
    }

    public function testRefusesStampsFromTooFarAhead(): void
    {
        $now = (int) floor(microtime(true) * 1000);
        $soon = $now + \Sodeli\Sync\Change::MAX_AHEAD_MS - 60_000;
        self::assertSame(200, $this->push($this->space, [self::change('c1', 'r1', $soon, '{"a":1}')])->getStatusCode());

        foreach ([$now + \Sodeli\Sync\Change::MAX_AHEAD_MS + 60_000, 999_999_999_999_999] as $wall) {
            $response = $this->push($this->space, [self::change('c2', 'r1', 1, '{"a":2}'), self::change('c3', 'r1', $wall, '{"a":3}')]);
            self::assertSame(409, $response->getStatusCode());
            $body = json_decode((string) $response->getBody(), true);
            self::assertIsArray($body);
            self::assertSame('stamp-ahead', $body['error']);
            self::assertSame('changes.1', $body['field']);
            self::assertIsInt($body['now']);
            self::assertEqualsWithDelta($now, $body['now'], 60_000);
        }
        // Nothing of a push refused is stored.
        $changes = json_decode((string) $this->request('GET', "/api/spaces/{$this->space}/changes", $this->auth())->getBody(), true);
        self::assertIsArray($changes);
        self::assertIsArray($changes['changes']);
        self::assertCount(1, $changes['changes']);
    }

    public function testRefusesMalformedChanges(): void
    {
        $bad = [
            '{"changes":[]}',
            '{"changes":[{"id":"short","record":"r","type":"block","set":{"a":1},"hlc":"' . self::stamp(1) . '"}]}',
            '{"changes":[' . self::change('c1', 'r1', 1, '{}') . ']}',
            '{"changes":[' . self::change('c1', 'r1', 1, '{"bad field":1}') . ']}',
            '{"changes":[' . self::change('c1', 'r1', 1, '{"a":1}', 'Block') . ']}',
            '{"changes":[' . str_replace(self::stamp(1), '2026', self::change('c1', 'r1', 1, '{"a":1}')) . ']}',
        ];
        foreach ($bad as $body) {
            $response = $this->request('POST', "/api/spaces/{$this->space}/changes", $this->auth(), body: $body);
            self::assertSame(422, $response->getStatusCode(), $body);
        }
        self::assertSame(400, $this->request('POST', "/api/spaces/{$this->space}/changes", $this->auth(), body: '{')->getStatusCode());
        self::assertSame(401, $this->request('GET', "/api/spaces/{$this->space}/changes")->getStatusCode());
    }

    /** @return array<string, string> */
    private function auth(): array
    {
        return ['Authorization' => "Bearer {$this->token}"];
    }

    /** @param list<string> $changes JSON */
    private function push(string $space, array $changes): \Psr\Http\Message\ResponseInterface
    {
        return $this->request('POST', "/api/spaces/{$space}/changes", $this->auth(), body: '{"changes":[' . implode(',', $changes) . ']}');
    }

    private static function change(string $id, string $record, int $wall, string $set, string $type = 'block'): string
    {
        return sprintf('{"id":"%s","record":"%s","type":"%s","set":%s,"hlc":"%s"}', self::id($id), $record, $type, $set, self::stamp($wall));
    }

    private static function id(string $name): string
    {
        return str_pad($name, 22, 'x');
    }

    private static function stamp(int $wall): string
    {
        return sprintf('%015d-0000-aaaaaaaaaaaaaaaa', $wall);
    }
}
