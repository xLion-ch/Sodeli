<?php

declare(strict_types=1);

namespace Sodeli\Tests;

final class SpacesTest extends DatabaseTestCase
{
    public function testEveryAccountStartsWithAPersonalSpace(): void
    {
        $admin = $this->setUpAdmin();

        $response = $this->request('GET', '/api/spaces', ['Authorization' => "Bearer {$admin}"]);

        self::assertSame(200, $response->getStatusCode());
        $spaces = self::json($response)['spaces'];
        self::assertIsArray($spaces);
        self::assertCount(1, $spaces);
        self::assertIsArray($spaces[0]);
        self::assertSame('owner', $spaces[0]['role']);
        self::assertTrue($spaces[0]['personal']);
        self::assertIsString($spaces[0]['id']);
        self::assertMatchesRegularExpression('/^[A-Za-z0-9_-]{22}$/', $spaces[0]['id']);
    }

    public function testListsOnlyTheUsersOwnSpaces(): void
    {
        $admin = $this->setUpAdmin();
        $this->pdo->exec("INSERT INTO users (email, name, password_hash, created_at) VALUES ('other@example.com', 'Other', 'x', UTC_TIMESTAMP())");
        $this->pdo->exec("INSERT INTO spaces (id, created_at) VALUES ('theirsXXXXXXXXXXXXXXXX', UTC_TIMESTAMP())");
        $this->pdo->exec("INSERT INTO space_members (space_id, user_id, role, created_at) VALUES ('theirsXXXXXXXXXXXXXXXX', 2, 'owner', UTC_TIMESTAMP())");

        $spaces = self::json($this->request('GET', '/api/spaces', ['Authorization' => "Bearer {$admin}"]))['spaces'];

        self::assertIsArray($spaces);
        self::assertSame([], array_values(array_filter($spaces, static fn(mixed $space): bool => is_array($space) && $space['id'] === 'theirsXXXXXXXXXXXXXXXX')));
        self::assertCount(1, $spaces);
    }

    public function testNeedsALogin(): void
    {
        self::assertSame(401, $this->request('GET', '/api/spaces')->getStatusCode());
    }
}
