<?php

declare(strict_types=1);

namespace Sodeli\Tests;

use Psr\Http\Message\ResponseInterface;

final class UserRemovalTest extends DatabaseTestCase
{
    private const string SHARED = 'ssssssssssssssssssssss';
    private const string FILE = 'ffffffffffffffffffffff';

    private string $admin;
    /** @var array{id: int, token: string} */
    private array $grace;
    /** @var array{id: int, token: string} */
    private array $henry;
    private int $changes = 0;

    protected function setUp(): void
    {
        parent::setUp();
        $this->admin = $this->setUpAdmin();
        $this->grace = $this->setUpUser($this->admin, 'grace@example.com', 'Grace');
        $this->henry = $this->setUpUser($this->admin, 'henry@example.com', 'Henry');
        self::assertSame(204, $this->as($this->admin, 'POST', '/api/auth/confirm', ['password' => 'a long password'])->getStatusCode());
    }

    public function testDeletesTheSpacesNoOneElseHasAndHandsOnTheShared(): void
    {
        // Grace's own space, with a page and a file.
        $own = $this->personalSpace($this->grace['token']);
        $this->push($this->grace['token'], $own, 'diary', ['title' => 'Diary', 'parent' => null]);
        $upload = $this->request('PUT', "/api/spaces/{$own}/files/" . self::FILE, ['Authorization' => "Bearer {$this->grace['token']}", 'Content-Type' => 'image/png'], body: 'secret');
        self::assertSame(200, $upload->getStatusCode(), (string) $upload->getBody());
        self::assertFileExists("{$this->root}/var/files/{$own}/" . self::FILE);
        // A space Grace owns, shared with Henry, with a link of hers.
        $this->push($this->grace['token'], self::SHARED, 'notes', ['title' => 'Notes', 'parent' => null]);
        $shared = $this->as($this->grace['token'], 'POST', '/api/spaces/' . self::SHARED . '/members', ['user' => $this->henry['id'], 'role' => 'editor']);
        self::assertSame(204, $shared->getStatusCode(), (string) $shared->getBody());
        $link = self::json($this->as($this->grace['token'], 'POST', '/api/spaces/' . self::SHARED . '/links', ['page' => 'notes']))['url'];
        self::assertIsString($link);

        self::assertSame(204, $this->as($this->admin, 'DELETE', "/api/admin/users/{$this->grace['id']}")->getStatusCode());

        self::assertSame(401, $this->as($this->grace['token'], 'GET', '/api/auth/me')->getStatusCode());
        self::assertSame(401, $this->request('POST', '/api/auth/login', json: ['email' => 'grace@example.com', 'password' => 'another long password', 'deviceName' => 'Phone'])->getStatusCode());
        self::assertSame([], $this->column("SELECT id FROM spaces WHERE id = '{$own}'"));
        self::assertSame([], $this->column("SELECT id FROM records WHERE space_id = '{$own}'"));
        self::assertFileDoesNotExist("{$this->root}/var/files/{$own}/" . self::FILE);
        // Henry keeps the shared space, now as its owner; Grace's link is gone.
        self::assertSame(['owner'], $this->column('SELECT role FROM space_members WHERE space_id = \'' . self::SHARED . "' AND user_id = {$this->henry['id']}"));
        self::assertSame(['notes'], $this->column('SELECT id FROM records WHERE space_id = \'' . self::SHARED . "'"));
        self::assertSame(404, $this->request('GET', '/api/shared/' . basename($link))->getStatusCode());
        self::assertSame(['admin@example.com', 'henry@example.com'], array_column(self::list(self::json($this->as($this->admin, 'GET', '/api/users'))['users']), 'email'));
    }

    public function testIsTheAdminsWithAFreshConfirmation(): void
    {
        self::assertSame(403, $this->as($this->henry['token'], 'DELETE', "/api/admin/users/{$this->grace['id']}")->getStatusCode());
        self::assertSame('self', self::json($this->as($this->admin, 'DELETE', '/api/admin/users/1'))['error']);
        self::assertSame(404, $this->as($this->admin, 'DELETE', '/api/admin/users/99')->getStatusCode());

        $this->pdo->exec('UPDATE devices SET confirmed_until = NULL');
        $refused = $this->as($this->admin, 'DELETE', "/api/admin/users/{$this->grace['id']}");
        self::assertSame(403, $refused->getStatusCode());
        self::assertSame('confirm-needed', self::json($refused)['error']);
        self::assertSame(200, $this->as($this->grace['token'], 'GET', '/api/auth/me')->getStatusCode());
    }

    private function personalSpace(string $token): string
    {
        foreach (self::list(self::json($this->as($token, 'GET', '/api/spaces'))['spaces']) as $space) {
            if ($space['personal'] === true && is_string($space['id'])) {
                return $space['id'];
            }
        }
        self::fail('No personal space');
    }

    /** @param array<string, mixed> $fields */
    private function push(string $token, string $space, string $record, array $fields): void
    {
        $this->changes++;
        $response = $this->as($token, 'POST', "/api/spaces/{$space}/changes", ['changes' => [[
            'id' => str_pad("c{$this->changes}", 22, 'x'),
            'record' => $record,
            'type' => 'page',
            'set' => $fields,
            'hlc' => sprintf('%015d-0000-0000000000000001', $this->changes),
        ]]]);
        self::assertSame(200, $response->getStatusCode(), (string) $response->getBody());
    }

    /** @param array<string, mixed>|null $json */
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
