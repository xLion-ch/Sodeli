<?php

declare(strict_types=1);

namespace Sodeli\Tests;

use Slim\Psr7\Factory\ServerRequestFactory;
use Sodeli\CalDav\BasicAuth;
use Sodeli\Kernel;
use Sodeli\Paths;

final class CalendarPasswordsTest extends DatabaseTestCase
{
    public function testMakesListsAndRevokesCalendarPasswords(): void
    {
        $token = $this->setUpAdmin();

        $made = $this->request('POST', '/api/calendar-passwords', ['Authorization' => "Bearer {$token}"], ['name' => 'iPhone', 'password' => 'a long password']);

        self::assertSame(201, $made->getStatusCode(), (string) $made->getBody());
        $body = self::json($made);
        self::assertSame('iPhone', $body['name']);
        self::assertIsString($body['password']);
        self::assertMatchesRegularExpression('/^[a-z]{4}(-[a-z]{4}){4}$/', $body['password']);
        $id = $body['id'];
        self::assertIsInt($id);
        $list = self::json($this->request('GET', '/api/calendar-passwords', ['Authorization' => "Bearer {$token}"]))['passwords'];
        self::assertIsArray($list);
        self::assertSame(['iPhone'], array_column($list, 'name'));
        self::assertIsArray($list[0]);
        self::assertArrayNotHasKey('password', $list[0]);
        // Not among the app's devices.
        $devices = self::json($this->request('GET', '/api/devices', ['Authorization' => "Bearer {$token}"]))['devices'];
        self::assertIsArray($devices);
        self::assertSame(['Test'], array_column($devices, 'name'));
        self::assertSame(404, $this->request('DELETE', "/api/devices/{$id}", ['Authorization' => "Bearer {$token}"])->getStatusCode());

        self::assertSame(204, $this->request('DELETE', "/api/calendar-passwords/{$id}", ['Authorization' => "Bearer {$token}"])->getStatusCode());
        self::assertSame([], self::json($this->request('GET', '/api/calendar-passwords', ['Authorization' => "Bearer {$token}"]))['passwords']);
    }

    public function testAsksForTheAccountsPassword(): void
    {
        $token = $this->setUpAdmin();

        $response = $this->request('POST', '/api/calendar-passwords', ['Authorization' => "Bearer {$token}"], ['name' => 'iPhone', 'password' => 'wrong']);

        self::assertSame(403, $response->getStatusCode());
        self::assertSame('wrong-password', self::json($response)['error']);
        self::assertSame([], $this->column("SELECT id FROM devices WHERE kind = 'caldav'"));
    }

    public function testTheApiRefusesACalendarPassword(): void
    {
        $token = $this->setUpAdmin();
        $password = $this->calendarPassword($token);

        self::assertSame(401, $this->request('GET', '/api/auth/me', ['Authorization' => "Bearer {$password}"])->getStatusCode());
        self::assertSame(401, $this->request('GET', '/api/auth/me', ['Authorization' => 'Basic ' . base64_encode("admin@example.com:{$password}")])->getStatusCode());
    }

    public function testBasicAuthTakesTheEmailAndACalendarPasswordAlone(): void
    {
        $token = $this->setUpAdmin();
        $password = $this->calendarPassword($token);

        $found = $this->authenticate('Admin@Example.com', strtoupper(str_replace('-', ' ', $password)));
        self::assertNotNull($found);
        self::assertSame('admin@example.com', $found['user']->email);
        self::assertEquals($this->column("SELECT id FROM devices WHERE kind = 'caldav'"), [$found['deviceId']]);

        self::assertNull($this->authenticate('admin@example.com', 'a long password'));
        self::assertNull($this->authenticate('admin@example.com', $token));
        self::assertNull($this->authenticate('other@example.com', $password));
        self::assertNull($this->authenticate(null, null));
    }

    public function testBasicAuthFailuresAreThrottled(): void
    {
        $token = $this->setUpAdmin();
        $password = $this->calendarPassword($token);

        for ($i = 0; $i < BasicAuth::MAX_FAILURES_PER_ADDRESS; $i++) {
            self::assertNull($this->authenticate('admin@example.com', 'aaaa-aaaa-aaaa-aaaa-aaaa', '198.51.100.7'));
        }

        self::assertNull($this->authenticate('admin@example.com', $password, '198.51.100.7'));
        // A stranger's failures hold up their own address alone, not the account's calendars.
        self::assertNotNull($this->authenticate('admin@example.com', $password));
        // The app's login isn't held up by CalDAV's failures.
        self::assertSame(200, $this->request('POST', '/api/auth/login', json: ['email' => 'admin@example.com', 'password' => 'a long password', 'deviceName' => 'Phone'])->getStatusCode());
    }

    private function calendarPassword(string $token): string
    {
        $password = self::json($this->request('POST', '/api/calendar-passwords', ['Authorization' => "Bearer {$token}"], ['name' => 'Mac', 'password' => 'a long password']))['password'];
        self::assertIsString($password);

        return $password;
    }

    /** @return array{user: \Sodeli\Account\User, deviceId: int}|null */
    private function authenticate(?string $email, ?string $password, string $address = '192.0.2.1'): ?array
    {
        $request = (new ServerRequestFactory())->createServerRequest('PROPFIND', 'https://sodeli.test/caldav/', ['REMOTE_ADDR' => $address]);
        if ($email !== null) {
            $request = $request->withHeader('Authorization', 'Basic ' . base64_encode("{$email}:{$password}"));
        }
        $auth = Kernel::create($this->config(), new Paths($this->root), $this->definitions())->getContainer()->get(BasicAuth::class);
        self::assertInstanceOf(BasicAuth::class, $auth);

        return $auth->authenticate($request);
    }
}
