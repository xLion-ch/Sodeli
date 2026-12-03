<?php

declare(strict_types=1);

namespace Sodeli\Tests;

final class DevicesTest extends DatabaseTestCase
{
    public function testListsTheUsersDevicesAndMarksThisOne(): void
    {
        $first = $this->setUpAdmin();
        $second = $this->login('admin@example.com');

        $response = $this->request('GET', '/api/devices', ['Authorization' => "Bearer {$second}"]);

        self::assertSame(200, $response->getStatusCode());
        $devices = self::json($response)['devices'];
        self::assertIsArray($devices);
        self::assertCount(2, $devices);
        // The most recently seen first, which ties break by the newest.
        self::assertSame(['Phone' => true, 'Test' => false], array_column($devices, 'current', 'name'));
        self::assertIsArray($devices[0]);
        self::assertIsString($devices[0]['lastSeenAt']);
        self::assertMatchesRegularExpression('/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/', $devices[0]['lastSeenAt']);
        self::assertNotSame($first, $second);
    }

    public function testRevokesAnotherDevice(): void
    {
        $first = $this->setUpAdmin();
        $second = $this->login('admin@example.com');
        $id = $this->column("SELECT id FROM devices WHERE name = 'Phone'")[0];
        self::assertIsNumeric($id);

        self::assertSame(204, $this->request('DELETE', "/api/devices/{$id}", ['Authorization' => "Bearer {$first}"])->getStatusCode());

        self::assertSame(401, $this->request('GET', '/api/auth/me', ['Authorization' => "Bearer {$second}"])->getStatusCode());
        self::assertSame(200, $this->request('GET', '/api/auth/me', ['Authorization' => "Bearer {$first}"])->getStatusCode());
    }

    public function testCantRevokeSomeoneElsesDevice(): void
    {
        $admin = $this->setUpAdmin();
        $this->pdo->exec("INSERT INTO users (email, name, password_hash, created_at) VALUES ('other@example.com', 'Other', 'x', UTC_TIMESTAMP())");
        $this->pdo->exec("INSERT INTO devices (user_id, name, token_hash, created_at, last_seen_at) VALUES (2, 'Theirs', REPEAT('a', 64), UTC_TIMESTAMP(), UTC_TIMESTAMP())");
        $id = $this->column("SELECT id FROM devices WHERE name = 'Theirs'")[0];
        self::assertIsNumeric($id);

        $response = $this->request('DELETE', "/api/devices/{$id}", ['Authorization' => "Bearer {$admin}"]);

        self::assertSame(404, $response->getStatusCode());
        self::assertSame(['Theirs'], $this->column('SELECT name FROM devices WHERE user_id = 2'));
    }

    public function testForgetsADeviceUnusedFor90Days(): void
    {
        $first = $this->setUpAdmin();
        $second = $this->login('admin@example.com');
        $this->pdo->exec("UPDATE devices SET last_seen_at = UTC_TIMESTAMP() - INTERVAL 91 DAY WHERE name = 'Phone'");

        self::assertSame(401, $this->request('GET', '/api/auth/me', ['Authorization' => "Bearer {$second}"])->getStatusCode());
        // Gone at the next list, so it isn't shown as logged in.
        $devices = self::json($this->request('GET', '/api/devices', ['Authorization' => "Bearer {$first}"]))['devices'];
        self::assertIsArray($devices);
        self::assertSame(['Test'], array_column($devices, 'name'));
        self::assertSame(['Test'], $this->column("SELECT name FROM devices WHERE kind = 'app'"));
    }

    public function testKeepsADeviceInUse(): void
    {
        $first = $this->setUpAdmin();
        $this->pdo->exec('UPDATE devices SET last_seen_at = UTC_TIMESTAMP() - INTERVAL 89 DAY');

        // Seen just now, so its 90 days start again.
        foreach (['after 89 days', 'and 2 days later'] as $when) {
            self::assertSame(200, $this->request('GET', '/api/auth/me', ['Authorization' => "Bearer {$first}"])->getStatusCode(), $when);
            $this->pdo->exec('UPDATE devices SET last_seen_at = last_seen_at - INTERVAL 2 DAY');
        }
    }

    private function login(string $email): string
    {
        $token = self::json($this->request('POST', '/api/auth/login', json: ['email' => $email, 'password' => 'a long password', 'deviceName' => 'Phone']))['token'];
        self::assertIsString($token);

        return $token;
    }
}
