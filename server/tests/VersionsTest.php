<?php

declare(strict_types=1);

namespace Sodeli\Tests;

use Psr\Http\Message\ResponseInterface;

final class VersionsTest extends DatabaseTestCase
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

    public function testStoresVersionsOnceAndListsThemWithWhoMadeThem(): void
    {
        $now = (int) (microtime(true) * 1000);
        $first = self::version('v1', 'page', $now - 60_000, '{"title":"Draft","blocks":[],"props":{}}');
        $second = self::version('v2', 'page', $now, '{"title":"Done","blocks":[]}');

        $push = $this->push([$first, $second, $first]);
        self::assertSame(200, $push->getStatusCode(), (string) $push->getBody());
        self::assertSame(2, self::json($push)['stored']);
        self::assertSame(0, self::json($this->push([$second]))['stored']);
        $this->push([self::version('v3', 'other', $now, '{"title":"Other"}')]);

        $list = self::json($this->request('GET', "/api/spaces/{$this->space}/versions?page=page", $this->auth()));
        self::assertSame([
            ['id' => self::id('v2'), 'madeAt' => $now, 'author' => 'Admin', 'device' => 'Test'],
            ['id' => self::id('v1'), 'madeAt' => $now - 60_000, 'author' => 'Admin', 'device' => 'Test'],
        ], $list['versions']);

        $one = $this->request('GET', "/api/spaces/{$this->space}/versions/" . self::id('v1'), $this->auth());
        self::assertSame(200, $one->getStatusCode());
        self::assertSame('page', self::json($one)['page']);
        // Empty objects stay objects.
        self::assertStringContainsString('"snapshot":{"title":"Draft","blocks":[],"props":{}}', (string) $one->getBody());
    }

    public function testPrunesAPagesOldVersionsAsNewOnesArrive(): void
    {
        $now = (int) (microtime(true) * 1000);
        // Noon (UTC) 40 days ago, so the hours added below stay on that day whenever the tests run.
        $old = intdiv($now, 86_400_000) * 86_400_000 - 40 * 86_400_000 + 43_200_000;
        $this->push([
            self::version('morning', 'page', $old, '{"title":"a"}'),
            self::version('evening', 'page', $old + 3_600_000, '{"title":"b"}'),
        ]);

        $this->push([self::version('today', 'page', $now, '{"title":"c"}')]);

        $versions = self::json($this->request('GET', "/api/spaces/{$this->space}/versions?page=page", $this->auth()))['versions'];
        self::assertIsArray($versions);
        $ids = array_column($versions, 'id');
        self::assertSame([self::id('today'), self::id('evening')], $ids);
    }

    public function testKeepsOthersOutAndRefusesReadersAndMalformedVersions(): void
    {
        $theirs = str_repeat('t', 22);
        $this->pdo->exec("INSERT INTO spaces (id, created_at) VALUES ('{$theirs}', UTC_TIMESTAMP())");
        $now = (int) (microtime(true) * 1000);
        $version = self::version('v1', 'page', $now, '{"title":"x"}');

        self::assertSame(404, $this->push([$version], $theirs)->getStatusCode());
        self::assertSame(404, $this->request('GET', "/api/spaces/{$theirs}/versions?page=page", $this->auth())->getStatusCode());

        $this->pdo->exec("INSERT INTO space_members (space_id, user_id, role, created_at) VALUES ('{$theirs}', 1, 'reader', UTC_TIMESTAMP())");
        self::assertSame(403, $this->push([$version], $theirs)->getStatusCode());

        foreach ([
            self::version('v1', 'page', $now + 2 * 86_400_000, '{"title":"x"}'),
            self::version('v1', 'bad page', $now, '{"title":"x"}'),
            self::version('v1', 'page', $now, '"text"'),
            str_replace(self::id('v1'), 'short', $version),
        ] as $bad) {
            self::assertSame(422, $this->push([$bad])->getStatusCode(), $bad);
        }
        self::assertSame(404, $this->request('GET', "/api/spaces/{$this->space}/versions/" . self::id('none'), $this->auth())->getStatusCode());
        self::assertSame([0], $this->column('SELECT COUNT(*) FROM versions'));
    }

    /** @return array<string, string> */
    private function auth(): array
    {
        return ['Authorization' => "Bearer {$this->token}"];
    }

    /** @param list<string> $versions JSON */
    private function push(array $versions, ?string $space = null): ResponseInterface
    {
        $space ??= $this->space;

        return $this->request('POST', "/api/spaces/{$space}/versions", $this->auth(), body: '{"versions":[' . implode(',', $versions) . ']}');
    }

    private static function version(string $id, string $page, int $madeAt, string $snapshot): string
    {
        return sprintf('{"id":"%s","page":"%s","madeAt":%d,"snapshot":%s}', self::id($id), $page, $madeAt, $snapshot);
    }

    private static function id(string $name): string
    {
        return str_pad($name, 22, 'x');
    }
}
