<?php

declare(strict_types=1);

namespace Sodeli\Tests;

use Psr\Http\Message\ResponseInterface;

final class ShareLinksTest extends DatabaseTestCase
{
    private string $admin;
    private string $space;
    private int $changes = 0;

    protected function setUp(): void
    {
        parent::setUp();
        $this->admin = $this->setUpAdmin();
        $spaces = self::json($this->as($this->admin, 'GET', '/api/spaces'))['spaces'];
        self::assertIsArray($spaces);
        self::assertIsArray($spaces[0]);
        self::assertIsString($spaces[0]['id']);
        $this->space = $spaces[0]['id'];

        // Trip, with a subpage and a database whose row has a page of its own; Diary apart; Old in the trash.
        $this->write('trip', 'page', ['title' => 'Trip', 'parent' => null, 'cover' => 'sodeli-file:' . self::file('cover')]);
        $this->write('b1', 'block', ['page' => 'trip', 'kind' => 'paragraph', 'content' => 'Pack']);
        $this->write('b2', 'block', ['page' => 'trip', 'kind' => 'image', 'props' => ['url' => 'sodeli-file:' . self::file('photo')]]);
        $this->write('b3', 'block', ['page' => 'trip', 'kind' => 'paragraph', 'deleted' => true]);
        $this->write('route', 'page', ['title' => 'Route', 'parent' => 'trip']);
        $this->write('costs', 'page', ['title' => 'Costs', 'parent' => 'trip', 'kind' => 'database']);
        $this->write('p1', 'property', ['database' => 'costs', 'name' => 'Amount', 'type' => 'number']);
        $this->write('v1', 'view', ['database' => 'costs', 'layout' => 'table']);
        $this->write('row', 'page', ['title' => 'Train', 'parent' => 'costs', 'v_p1' => 80]);
        $this->write('old', 'page', ['title' => 'Old', 'parent' => 'trip', 'deleted' => true]);
        $this->write('oldchild', 'page', ['title' => 'Under old', 'parent' => 'old']);
        $this->write('diary', 'page', ['title' => 'Diary', 'parent' => null]);
        $this->write('d1', 'block', ['page' => 'diary', 'kind' => 'image', 'props' => ['url' => 'sodeli-file:' . self::file('secret')]]);
        foreach (['cover', 'photo', 'secret'] as $name) {
            $upload = $this->request('PUT', "/api/spaces/{$this->space}/files/" . self::file($name), [
                'Authorization' => "Bearer {$this->admin}",
                'Content-Type' => 'image/png',
                'X-File-Name' => "{$name}.png",
            ], body: $name);
            self::assertSame(200, $upload->getStatusCode(), (string) $upload->getBody());
        }
    }

    public function testShowsAPageAndItsSubpagesWithoutALogin(): void
    {
        $link = $this->link('trip');
        self::assertMatchesRegularExpression('~^https://sodeli\.test/shared/[A-Za-z0-9_-]{43}$~', $link);

        $response = $this->request('GET', '/api/shared/' . basename($link));

        self::assertSame(200, $response->getStatusCode());
        $body = self::json($response);
        self::assertSame($this->space, $body['space']);
        self::assertSame('trip', $body['page']);
        self::assertIsArray($body['records']);
        $ids = array_map(static fn(mixed $record): mixed => is_array($record) ? $record['id'] : null, $body['records']);
        sort($ids);
        self::assertSame(['b1', 'b2', 'costs', 'p1', 'route', 'row', 'trip', 'v1'], $ids);
    }

    public function testServesOnlyTheFilesItsPagesUse(): void
    {
        $token = basename($this->link('trip'));

        $photo = $this->request('GET', "/api/shared/{$token}/files/" . self::file('photo'));
        self::assertSame(200, $photo->getStatusCode());
        self::assertSame('photo', (string) $photo->getBody());
        self::assertSame('image/png', $photo->getHeaderLine('X-File-Type'));
        // A cover from before covers went isn't shown, so not served either.
        self::assertSame(404, $this->request('GET', "/api/shared/{$token}/files/" . self::file('cover'))->getStatusCode());
        self::assertSame(404, $this->request('GET', "/api/shared/{$token}/files/" . self::file('secret'))->getStatusCode());
    }

    public function testListsAndRevokesLinks(): void
    {
        $token = basename($this->link('trip'));
        $this->link('trip');

        $links = self::json($this->as($this->admin, 'GET', "/api/spaces/{$this->space}/links?page=trip"))['links'];
        self::assertIsArray($links);
        self::assertCount(2, $links);
        self::assertIsArray($links[1]);
        self::assertSame('Admin', $links[1]['createdBy']);
        $first = $links[1]['id'];
        self::assertIsInt($first);

        self::assertSame(204, $this->as($this->admin, 'DELETE', "/api/spaces/{$this->space}/links/{$first}")->getStatusCode());
        self::assertSame(404, $this->request('GET', "/api/shared/{$token}")->getStatusCode());
        self::assertSame(404, $this->request('GET', '/api/shared/' . str_repeat('x', 43))->getStatusCode());
    }

    public function testLeadsNowhereOnceThePageIsInTheTrash(): void
    {
        $token = basename($this->link('route'));
        $this->write('trip', 'page', ['deleted' => true]);

        self::assertSame(404, $this->request('GET', "/api/shared/{$token}")->getStatusCode());
        self::assertSame('page', self::json($this->as($this->admin, 'POST', "/api/spaces/{$this->space}/links", ['page' => 'old']))['field']);
        self::assertSame('page', self::json($this->as($this->admin, 'POST', "/api/spaces/{$this->space}/links", ['page' => 'b1']))['field']);
    }

    public function testListsTheSpacesLinkedPagesForItsMembers(): void
    {
        self::assertSame(['pages' => []], self::json($this->as($this->admin, 'GET', "/api/spaces/{$this->space}/linked-pages")));
        $this->link('trip');
        $this->link('trip', true);
        $this->link('diary');

        self::assertSame(['pages' => ['diary', 'trip']], self::json($this->as($this->admin, 'GET', "/api/spaces/{$this->space}/linked-pages")));

        $grace = $this->setUpUser($this->admin, 'grace@example.com', 'Grace');
        self::assertSame(404, $this->as($grace['token'], 'GET', "/api/spaces/{$this->space}/linked-pages")->getStatusCode());
        self::assertSame(404, $this->as($this->admin, 'GET', '/api/spaces/nonsense/linked-pages')->getStatusCode());
    }

    public function testOnlyOwnersAndEditorsMakeLinks(): void
    {
        $shared = str_repeat('r', 22);
        $grace = $this->setUpUser($this->admin, 'grace@example.com', 'Grace');
        $this->pdo->exec("INSERT INTO spaces (id, created_at) VALUES ('{$shared}', UTC_TIMESTAMP())");
        $this->pdo->exec("INSERT INTO space_members (space_id, user_id, role, created_at) VALUES ('{$shared}', {$grace['id']}, 'reader', UTC_TIMESTAMP())");

        $response = $this->as($grace['token'], 'POST', "/api/spaces/{$shared}/links", ['page' => 'trip']);

        self::assertSame(403, $response->getStatusCode());
        self::assertSame(404, $this->as($grace['token'], 'GET', "/api/spaces/{$this->space}/links?page=trip")->getStatusCode());
    }

    public function testPullsTheLinksRecordsAndOnlyTheChangesToThem(): void
    {
        $token = basename($this->link('trip'));
        $start = self::json($this->request('GET', "/api/shared/{$token}/records"));
        self::assertIsArray($start['records']);
        self::assertCount(8, $start['records']);
        self::assertNull($start['next']);
        self::assertIsInt($start['cursor']);

        $this->write('b1', 'block', ['content' => 'Pack light']);
        $this->write('d1', 'block', ['content' => 'Secret']);
        $this->write('b1', 'block', ['deleted' => true]);
        $pulled = self::json($this->request('GET', "/api/shared/{$token}/changes?after={$start['cursor']}"));

        self::assertIsArray($pulled['changes']);
        // b1 as it is now, deleted: that alone, not what it said.
        self::assertSame([['record' => 'b1', 'set' => ['deleted' => true]]], array_map(
            static fn(array $change): array => ['record' => $change['record'], 'set' => $change['set']],
            self::list($pulled['changes']),
        ));
        self::assertFalse($pulled['more']);
        self::assertSame(422, $this->request('GET', "/api/shared/{$token}/changes?after=x")->getStatusCode());
    }

    public function testShowsNoneOfWhatThePagesSaidBefore(): void
    {
        $this->write('b1', 'block', ['content' => 'A draft no one should see']);
        $this->write('moved', 'block', ['page' => 'diary', 'kind' => 'paragraph', 'content' => 'Dear diary']);
        $this->write('moved', 'block', ['page' => 'trip', 'content' => 'Tickets']);
        $this->write('b1', 'block', ['content' => 'Pack']);
        $token = basename($this->link('trip'));

        $response = $this->request('GET', "/api/shared/{$token}/changes?after=0");

        self::assertSame(200, $response->getStatusCode());
        $body = (string) $response->getBody();
        self::assertStringNotContainsString('A draft no one should see', $body);
        self::assertStringNotContainsString('Dear diary', $body);
        self::assertStringNotContainsString('Secret', $body);
        // The records as they are now, each field with its stamp, as the records' pull has them.
        $records = [];
        foreach (self::list(self::json($this->request('GET', "/api/shared/{$token}/records"))['records']) as $record) {
            self::assertIsString($record['id']);
            $records[$record['id']] = $record;
        }
        $merged = [];
        foreach (self::list(self::json($response)['changes']) as $change) {
            self::assertIsString($change['record']);
            self::assertIsArray($change['set']);
            foreach ($change['set'] as $field => $value) {
                $merged[$change['record']]['fields'][$field] = $value;
                $merged[$change['record']]['stamps'][$field] = $change['hlc'];
            }
        }
        foreach (['b1', 'moved', 'route', 'row'] as $id) {
            self::assertEquals(['fields' => $records[$id]['fields'], 'stamps' => $records[$id]['stamps']], $merged[$id], $id);
        }
        self::assertSame(['deleted' => true], $merged['b3']['fields']);
        self::assertArrayNotHasKey('d1', $merged);
    }

    public function testALinkGoesWithItsMakersMembership(): void
    {
        $shared = str_repeat('r', 22);
        $grace = $this->setUpUser($this->admin, 'grace@example.com', 'Grace');
        $this->pdo->exec("INSERT INTO spaces (id, created_at) VALUES ('{$shared}', UTC_TIMESTAMP())");
        $this->pdo->exec("INSERT INTO space_members (space_id, user_id, role, created_at) VALUES ('{$shared}', 1, 'owner', UTC_TIMESTAMP()), ('{$shared}', {$grace['id']}, 'editor', UTC_TIMESTAMP())");
        $push = $this->as($grace['token'], 'POST', "/api/spaces/{$shared}/changes", ['changes' => [[
            'id' => str_repeat('g', 22), 'record' => 'notes', 'type' => 'page', 'set' => ['title' => 'Notes', 'parent' => null],
            'hlc' => '000000000000001-0000-0000000000000002',
        ]]]);
        self::assertSame(200, $push->getStatusCode(), (string) $push->getBody());
        $made = $this->as($grace['token'], 'POST', "/api/spaces/{$shared}/links", ['page' => 'notes']);
        $url = self::json($made)['url'];
        self::assertIsString($url);
        $token = basename($url);
        self::assertSame(200, $this->request('GET', "/api/shared/{$token}")->getStatusCode());
        self::assertSame(['notes'], self::json($this->as($this->admin, 'GET', "/api/spaces/{$shared}/linked-pages"))['pages']);

        self::assertSame(204, $this->as($this->admin, 'DELETE', "/api/spaces/{$shared}/members/{$grace['id']}")->getStatusCode());

        self::assertSame(404, $this->request('GET', "/api/shared/{$token}")->getStatusCode());
        self::assertSame(404, $this->request('GET', "/api/shared/{$token}/records")->getStatusCode());
        self::assertSame([], self::json($this->as($this->admin, 'GET', "/api/spaces/{$shared}/links?page=notes"))['links']);
        self::assertSame([], self::json($this->as($this->admin, 'GET', "/api/spaces/{$shared}/linked-pages"))['pages']);
        self::assertSame([0], $this->column('SELECT COUNT(*) FROM share_links'));
    }

    public function testAReadOnlyLinkTakesNoEdits(): void
    {
        $link = self::json($this->request('GET', '/api/shared/' . basename($this->link('trip'))));
        self::assertFalse($link['editable']);

        $response = $this->pushThrough(basename($this->link('trip')), [['b1', 'block', ['content' => 'Mine']]]);

        self::assertSame(403, $response->getStatusCode());
        self::assertSame('read-only', self::json($response)['error']);
    }

    public function testAnEditableLinkEditsItsPagesAsItsMaker(): void
    {
        $token = basename($this->link('trip', true));
        self::assertTrue(self::json($this->request('GET', "/api/shared/{$token}"))['editable']);
        $links = self::list(self::json($this->as($this->admin, 'GET', "/api/spaces/{$this->space}/links?page=trip"))['links']);
        self::assertTrue($links[0]['editable']);

        // Its text, a row's cell, a new subpage with its blocks, a property, its title: all within its pages.
        $response = $this->pushThrough($token, [
            ['b1', 'block', ['content' => 'Pack light']],
            ['row', 'page', ['v_p1' => 95]],
            ['new', 'page', ['title' => 'Packing', 'parent' => 'route']],
            ['n1', 'block', ['page' => 'new', 'kind' => 'paragraph']],
            ['n1', 'block', ['content' => 'Socks']],
            ['p2', 'property', ['database' => 'costs', 'name' => 'Paid', 'type' => 'checkbox']],
            ['trip', 'page', ['title' => 'Our trip']],
            ['route', 'page', ['deleted' => true]],
        ]);

        self::assertSame(200, $response->getStatusCode(), (string) $response->getBody());
        self::assertSame(8, self::json($response)['stored']);
        // The admin's devices pull them, made by the admin, from no device.
        self::assertSame([1], $this->column("SELECT COUNT(DISTINCT user_id) FROM changes WHERE device_id IS NULL AND record_id IN ('b1', 'n1', 'trip')"));
        $fields = $this->column("SELECT fields FROM records WHERE id = 'n1'");
        self::assertIsString($fields[0]);
        self::assertSame(['page' => 'new', 'kind' => 'paragraph', 'content' => 'Socks'], json_decode($fields[0], true));
    }

    public function testAnEditableLinkStaysWithinItsPages(): void
    {
        $token = basename($this->link('route', true));
        $refused = [
            'another page' => [['diary', 'page', ['title' => 'Mine']]],
            "another page's block" => [['d1', 'block', ['content' => 'Mine']]],
            'a block moved out' => [['n2', 'block', ['page' => 'route', 'kind' => 'paragraph']], ['n2', 'block', ['page' => 'trip']]],
            'a new page elsewhere' => [['new', 'page', ['title' => 'New', 'parent' => 'trip']]],
            'a new page at the top' => [['new', 'page', ['title' => 'New', 'parent' => null]]],
            "the link's page moved" => [['route', 'page', ['parent' => null]]],
            "the link's page in the trash" => [['route', 'page', ['deleted' => true]]],
            'deleting for good' => [['sub', 'page', ['title' => 'Sub', 'parent' => 'route']], ['sub', 'page', ['purged' => true]]],
            'the space' => [[$this->space, 'space', ['name' => 'Mine']]],
            'a record as another type' => [['route', 'block', ['page' => 'route']]],
        ];
        foreach ($refused as $what => $changes) {
            $response = $this->pushThrough($token, $changes);
            self::assertSame(403, $response->getStatusCode(), $what);
            self::assertSame('out-of-scope', self::json($response)['error'], $what);
        }
        self::assertSame([0], $this->column("SELECT COUNT(*) FROM changes WHERE device_id IS NULL"));
    }

    public function testAnEditableLinkEditsNoMoreOnceItsMakerCant(): void
    {
        $shared = str_repeat('r', 22);
        $grace = $this->setUpUser($this->admin, 'grace@example.com', 'Grace');
        $this->pdo->exec("INSERT INTO spaces (id, created_at) VALUES ('{$shared}', UTC_TIMESTAMP())");
        $this->pdo->exec("INSERT INTO space_members (space_id, user_id, role, created_at) VALUES ('{$shared}', {$grace['id']}, 'editor', UTC_TIMESTAMP())");
        $push = $this->as($grace['token'], 'POST', "/api/spaces/{$shared}/changes", ['changes' => [[
            'id' => str_repeat('g', 22), 'record' => 'notes', 'type' => 'page', 'set' => ['title' => 'Notes', 'parent' => null],
            'hlc' => '000000000000001-0000-0000000000000002',
        ]]]);
        self::assertSame(200, $push->getStatusCode(), (string) $push->getBody());
        $made = $this->as($grace['token'], 'POST', "/api/spaces/{$shared}/links", ['page' => 'notes', 'editable' => true]);
        self::assertSame(201, $made->getStatusCode());
        $url = self::json($made)['url'];
        self::assertIsString($url);
        $token = basename($url);
        self::assertSame(200, $this->pushThrough($token, [['notes', 'page', ['title' => 'Our notes']]])->getStatusCode());

        $this->pdo->exec("UPDATE space_members SET role = 'reader' WHERE user_id = {$grace['id']}");

        $response = $this->pushThrough($token, [['notes', 'page', ['title' => 'Mine']]]);
        self::assertSame(403, $response->getStatusCode());
        self::assertSame('read-only', self::json($response)['error']);
        self::assertSame('editable', self::json($this->as($this->admin, 'POST', "/api/spaces/{$this->space}/links", ['page' => 'trip', 'editable' => 'yes']))['field']);
    }

    private function link(string $page, bool $editable = false): string
    {
        $response = $this->as($this->admin, 'POST', "/api/spaces/{$this->space}/links", ['page' => $page, 'editable' => $editable]);
        self::assertSame(201, $response->getStatusCode(), (string) $response->getBody());
        $url = self::json($response)['url'];
        self::assertIsString($url);

        return $url;
    }

    /** @param array<string, mixed> $fields */
    private function write(string $record, string $type, array $fields): void
    {
        $this->changes++;
        $response = $this->as($this->admin, 'POST', "/api/spaces/{$this->space}/changes", ['changes' => [[
            'id' => str_pad("c{$this->changes}", 22, 'x'),
            'record' => $record,
            'type' => $type,
            'set' => $fields,
            'hlc' => sprintf('%015d-0000-0000000000000001', $this->changes),
        ]]]);
        self::assertSame(200, $response->getStatusCode(), (string) $response->getBody());
    }

    /** @param list<array{string, string, array<string, mixed>}> $changes record, type, fields */
    private function pushThrough(string $token, array $changes): ResponseInterface
    {
        $wire = [];
        foreach ($changes as [$record, $type, $fields]) {
            $this->changes++;
            $wire[] = [
                'id' => str_pad("l{$this->changes}", 22, 'x'),
                'record' => $record,
                'type' => $type,
                'set' => $fields,
                'hlc' => sprintf('%015d-0000-0000000000000009', $this->changes),
            ];
        }

        return $this->request('POST', "/api/shared/{$token}/changes", json: ['changes' => $wire]);
    }

    /** @return list<array<mixed>> */
    private static function list(mixed $value): array
    {
        self::assertIsArray($value);
        $list = [];
        foreach ($value as $item) {
            self::assertIsArray($item);
            $list[] = $item;
        }

        return $list;
    }

    private static function file(string $name): string
    {
        return str_pad($name, 22, 'x');
    }

    /** @param array<mixed>|null $json */
    private function as(string $token, string $method, string $path, ?array $json = null): ResponseInterface
    {
        return $this->request($method, $path, ['Authorization' => "Bearer {$token}"], $json);
    }
}
