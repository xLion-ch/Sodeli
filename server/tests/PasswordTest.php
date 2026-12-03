<?php

declare(strict_types=1);

namespace Sodeli\Tests;

use Psr\Http\Message\ResponseInterface;

final class PasswordTest extends DatabaseTestCase
{
    public function testChangesThePasswordAndLogsOutTheOtherDevices(): void
    {
        $here = $this->setUpAdmin();
        $other = $this->login('a long password');
        $calendar = $this->request('POST', '/api/calendar-passwords', ['Authorization' => "Bearer {$here}"], ['name' => 'Phone', 'password' => 'a long password']);
        self::assertSame(201, $calendar->getStatusCode(), (string) $calendar->getBody());

        $response = $this->change($here, 'a long password', 'a new long password');

        self::assertSame(204, $response->getStatusCode(), (string) $response->getBody());
        self::assertSame(200, $this->request('GET', '/api/auth/me', ['Authorization' => "Bearer {$here}"])->getStatusCode());
        self::assertSame(401, $this->request('GET', '/api/auth/me', ['Authorization' => "Bearer {$other}"])->getStatusCode());
        self::assertSame(401, $this->loginResponse('a long password')->getStatusCode());
        self::assertSame(200, $this->loginResponse('a new long password')->getStatusCode());
        self::assertSame([1], $this->column("SELECT COUNT(*) FROM devices WHERE kind = 'caldav'"));
    }

    public function testNeedsTheCurrentPassword(): void
    {
        $here = $this->setUpAdmin();

        $response = $this->change($here, 'a wrong password', 'a new long password');

        self::assertSame(403, $response->getStatusCode());
        self::assertSame('wrong-password', self::json($response)['error']);
        self::assertSame('password', self::json($response)['field']);
        self::assertSame(200, $this->loginResponse('a long password')->getStatusCode());
    }

    public function testNeedsALongEnoughNewPassword(): void
    {
        $here = $this->setUpAdmin();

        $response = $this->change($here, 'a long password', 'short');

        self::assertSame(422, $response->getStatusCode());
        self::assertSame('newPassword', self::json($response)['field']);
        self::assertSame(200, $this->loginResponse('a long password')->getStatusCode());
    }

    private function change(string $token, string $password, string $newPassword): ResponseInterface
    {
        return $this->request('POST', '/api/auth/password', ['Authorization' => "Bearer {$token}"], ['password' => $password, 'newPassword' => $newPassword]);
    }

    private function login(string $password): string
    {
        $token = self::json($this->loginResponse($password))['token'] ?? null;
        self::assertIsString($token);

        return $token;
    }

    private function loginResponse(string $password): ResponseInterface
    {
        return $this->request('POST', '/api/auth/login', json: ['email' => 'admin@example.com', 'password' => $password, 'deviceName' => 'Phone']);
    }
}
