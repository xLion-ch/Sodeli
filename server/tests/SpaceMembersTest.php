<?php

declare(strict_types=1);

namespace Sodeli\Tests;

use Psr\Http\Message\ResponseInterface;

final class SpaceMembersTest extends DatabaseTestCase
{
    private string $admin;
    /** @var array{id: int, token: string} */
    private array $grace;
    /** @var array{id: int, token: string} */
    private array $ada;
    private string $space;

    protected function setUp(): void
    {
        parent::setUp();
        $this->admin = $this->setUpAdmin();
        $this->grace = $this->setUpUser($this->admin, 'grace@example.com', 'Grace');
        $this->ada = $this->setUpUser($this->admin, 'ada@example.com', 'Ada');
        // A space the admin made, as a device does: with its first push.
        $this->space = str_repeat('s', 22);
        $push = $this->as($this->admin, 'POST', "/api/spaces/{$this->space}/changes", ['changes' => [[
            'id' => str_repeat('c', 22),
            'record' => $this->space,
            'type' => 'space',
            'set' => ['name' => 'Family'],
            'hlc' => '000000000000001-0000-0000000000000001',
        ]]]);
        self::assertSame(200, $push->getStatusCode(), (string) $push->getBody());
    }

    public function testListsTheServersUsersByName(): void
    {
        $users = self::json($this->as($this->grace['token'], 'GET', '/api/users'))['users'];

        self::assertSame(['Ada', 'Admin', 'Grace'], array_column(self::list($users), 'name'));
    }

    public function testSharesASpaceWithARole(): void
    {
        self::assertSame(204, $this->share($this->grace['id'], 'editor')->getStatusCode());

        $spaces = self::list(self::json($this->as($this->grace['token'], 'GET', '/api/spaces'))['spaces']);
        self::assertContains(['id' => $this->space, 'role' => 'editor', 'personal' => false, 'encrypted' => false], $spaces);
        $members = self::list(self::json($this->as($this->grace['token'], 'GET', "/api/spaces/{$this->space}/members"))['members']);
        self::assertSame([['Admin', 'owner'], ['Grace', 'editor']], array_map(static fn(array $member): array => [$member['name'], $member['role']], $members));
    }

    public function testOnlyOwnersManageMembers(): void
    {
        $this->share($this->grace['id'], 'editor');

        $response = $this->as($this->grace['token'], 'POST', "/api/spaces/{$this->space}/members", ['user' => $this->ada['id'], 'role' => 'reader']);

        self::assertSame(403, $response->getStatusCode());
        self::assertSame('not-owner', self::json($response)['error']);
        self::assertSame(403, $this->as($this->grace['token'], 'PUT', "/api/spaces/{$this->space}/members/{$this->grace['id']}", ['role' => 'owner'])->getStatusCode());
    }

    public function testKeepsOutsidersOut(): void
    {
        self::assertSame(404, $this->as($this->grace['token'], 'GET', "/api/spaces/{$this->space}/members")->getStatusCode());
        self::assertSame(404, $this->as($this->grace['token'], 'POST', "/api/spaces/{$this->space}/members", ['user' => $this->grace['id'], 'role' => 'owner'])->getStatusCode());
    }

    public function testChangesARoleAndRemovesAMember(): void
    {
        $this->share($this->grace['id'], 'editor');

        self::assertSame(204, $this->as($this->admin, 'PUT', "/api/spaces/{$this->space}/members/{$this->grace['id']}", ['role' => 'reader'])->getStatusCode());
        $push = $this->as($this->grace['token'], 'POST', "/api/spaces/{$this->space}/changes", ['changes' => [[
            'id' => str_repeat('d', 22),
            'record' => 'r1',
            'type' => 'page',
            'set' => ['title' => 'x'],
            'hlc' => '000000000000002-0000-0000000000000002',
        ]]]);
        self::assertSame(403, $push->getStatusCode());

        self::assertSame(204, $this->as($this->admin, 'DELETE', "/api/spaces/{$this->space}/members/{$this->grace['id']}")->getStatusCode());
        self::assertSame(404, $this->as($this->grace['token'], 'GET', "/api/spaces/{$this->space}/changes")->getStatusCode());
        self::assertSame(404, $this->as($this->admin, 'DELETE', "/api/spaces/{$this->space}/members/{$this->grace['id']}")->getStatusCode());
    }

    public function testLetsAMemberLeave(): void
    {
        $this->share($this->grace['id'], 'reader');
        $this->share($this->ada['id'], 'reader');

        self::assertSame(403, $this->as($this->grace['token'], 'DELETE', "/api/spaces/{$this->space}/members/{$this->ada['id']}")->getStatusCode());
        self::assertSame(204, $this->as($this->grace['token'], 'DELETE', "/api/spaces/{$this->space}/members/{$this->grace['id']}")->getStatusCode());

        self::assertSame(404, $this->as($this->grace['token'], 'GET', "/api/spaces/{$this->space}/members")->getStatusCode());
        self::assertSame(['Admin', 'Ada'], array_column(self::list(self::json($this->as($this->admin, 'GET', "/api/spaces/{$this->space}/members"))['members']), 'name'));
        // The last owner can't leave.
        self::assertSame('last-owner', self::json($this->as($this->admin, 'DELETE', "/api/spaces/{$this->space}/members/1"))['error']);
    }

    public function testNeverLeavesASpaceWithoutAnOwner(): void
    {
        $demote = $this->as($this->admin, 'PUT', "/api/spaces/{$this->space}/members/1", ['role' => 'editor']);
        $remove = $this->as($this->admin, 'DELETE', "/api/spaces/{$this->space}/members/1");

        self::assertSame(409, $demote->getStatusCode());
        self::assertSame('last-owner', self::json($demote)['error']);
        self::assertSame(409, $remove->getStatusCode());

        // With a second owner, the first may step down.
        $this->share($this->grace['id'], 'owner');
        self::assertSame(204, $this->as($this->admin, 'PUT', "/api/spaces/{$this->space}/members/1", ['role' => 'editor'])->getStatusCode());
    }

    public function testNeverSharesAPersonalSpace(): void
    {
        $personal = self::list(self::json($this->as($this->admin, 'GET', '/api/spaces'))['spaces'])[0]['id'];
        self::assertIsString($personal);

        $response = $this->as($this->admin, 'POST', "/api/spaces/{$personal}/members", ['user' => $this->grace['id'], 'role' => 'reader']);

        self::assertSame(422, $response->getStatusCode());
        self::assertSame('personal', self::json($response)['error']);
    }

    public function testValidatesWhatItsGiven(): void
    {
        $this->share($this->grace['id'], 'reader');

        self::assertSame('member', self::json($this->share($this->grace['id'], 'editor'))['error']);
        self::assertSame('user', self::json($this->share(999, 'editor'))['field']);
        self::assertSame('role', self::json($this->share($this->ada['id'], 'admin'))['field']);
        self::assertSame('user', self::json($this->as($this->admin, 'POST', "/api/spaces/{$this->space}/members", ['user' => '2', 'role' => 'reader']))['field']);
    }

    private function share(int $user, string $role): ResponseInterface
    {
        return $this->as($this->admin, 'POST', "/api/spaces/{$this->space}/members", ['user' => $user, 'role' => $role]);
    }

    /** @param array<mixed>|null $json */
    private function as(string $token, string $method, string $path, ?array $json = null): ResponseInterface
    {
        return $this->request($method, $path, ['Authorization' => "Bearer {$token}"], $json);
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
}
