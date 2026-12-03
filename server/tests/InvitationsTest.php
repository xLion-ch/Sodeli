<?php

declare(strict_types=1);

namespace Sodeli\Tests;

use Psr\Http\Message\ResponseInterface;

final class InvitationsTest extends DatabaseTestCase
{
    private string $admin;

    protected function setUp(): void
    {
        parent::setUp();
        $this->admin = $this->setUpAdmin();
    }

    public function testMakesALinkOnTheServersOwnAddressThatMakesOneAccount(): void
    {
        $response = $this->asAdmin('POST', '/api/invitations', ['note' => 'For Grace']);

        self::assertSame(201, $response->getStatusCode());
        $url = self::json($response)['url'];
        self::assertIsString($url);
        self::assertMatchesRegularExpression('~^https://sodeli\.test/join/[A-Za-z0-9_-]{43}$~', $url);
        $token = basename($url);

        // Where the server sends no emails, an invitation that names no address takes any.
        self::assertSame(['invitedBy' => 'Admin', 'email' => null, 'confirm' => false], self::json($this->request('GET', "/api/join/{$token}")));
        self::assertSame('mail-off', self::json($this->request('POST', "/api/join/{$token}/code", json: ['email' => 'grace@example.com']))['error']);

        $joined = $this->join($token, 'grace@example.com');
        self::assertSame(201, $joined->getStatusCode());
        $user = self::json($joined)['user'];
        self::assertSame(['id' => 2, 'email' => 'grace@example.com', 'name' => 'Grace', 'isAdmin' => false, 'twoFactor' => false], $user);
        $userToken = self::json($joined)['token'];
        self::assertIsString($userToken);
        self::assertSame(200, $this->request('GET', '/api/auth/me', ['Authorization' => "Bearer {$userToken}"])->getStatusCode());

        // Once only.
        self::assertSame('invitation-invalid', self::json($this->request('GET', "/api/join/{$token}"))['error']);
        self::assertSame(404, $this->join($token, 'another@example.com')->getStatusCode());
    }

    public function testListsTheOpenInvitationsWithoutTheirLinks(): void
    {
        $used = $this->invite();
        $this->asAdmin('POST', '/api/invitations', ['note' => 'For Alan']);
        $this->join($used, 'grace@example.com');

        $invitations = self::json($this->asAdmin('GET', '/api/invitations'))['invitations'];

        self::assertIsArray($invitations);
        self::assertCount(1, $invitations);
        self::assertIsArray($invitations[0]);
        self::assertSame('For Alan', $invitations[0]['note']);
        self::assertSame(['id', 'note', 'createdAt', 'expiresAt'], array_keys($invitations[0]));
    }

    public function testWithdrawsAnInvitation(): void
    {
        $token = $this->invite();
        $id = $this->column('SELECT id FROM invitations')[0];
        self::assertIsNumeric($id);

        self::assertSame(204, $this->asAdmin('DELETE', "/api/invitations/{$id}")->getStatusCode());

        self::assertSame(404, $this->join($token, 'grace@example.com')->getStatusCode());
    }

    public function testRefusesAnExpiredInvitation(): void
    {
        $token = $this->invite();
        $this->pdo->exec('UPDATE invitations SET expires_at = UTC_TIMESTAMP() - INTERVAL 1 SECOND');

        self::assertSame(404, $this->join($token, 'grace@example.com')->getStatusCode());
    }

    public function testRefusesAnAddressThatHasAnAccountAndKeepsTheInvitation(): void
    {
        $token = $this->invite();

        $response = $this->join($token, 'ADMIN@example.com');

        self::assertSame(409, $response->getStatusCode());
        self::assertSame(['email-taken', 'email'], [self::json($response)['error'], self::json($response)['field']]);
        self::assertSame(201, $this->join($token, 'grace@example.com')->getStatusCode());
    }

    public function testIsTheAdminsAlone(): void
    {
        $joined = self::json($this->join($this->invite(), 'grace@example.com'))['token'];
        self::assertIsString($joined);

        foreach ([['GET', '/api/invitations'], ['POST', '/api/invitations'], ['DELETE', '/api/invitations/1']] as [$method, $path]) {
            $response = $this->request($method, $path, ['Authorization' => "Bearer {$joined}"], $method === 'POST' ? [] : null);

            self::assertSame(403, $response->getStatusCode(), "{$method} {$path}");
        }
        self::assertSame(401, $this->request('GET', '/api/invitations')->getStatusCode());
    }

    public function testRefusesAMalformedToken(): void
    {
        self::assertSame(404, $this->request('GET', '/api/join/nonsense')->getStatusCode());
    }

    private function invite(): string
    {
        $url = self::json($this->asAdmin('POST', '/api/invitations', []))['url'];
        self::assertIsString($url);

        return basename($url);
    }

    private function join(string $token, string $email): ResponseInterface
    {
        return $this->request('POST', "/api/join/{$token}", json: [
            'email' => $email,
            'name' => 'Grace',
            'password' => 'another long password',
            'deviceName' => 'Phone',
        ]);
    }

    /** @param array<mixed>|null $json */
    private function asAdmin(string $method, string $path, ?array $json = null): ResponseInterface
    {
        return $this->request($method, $path, ['Authorization' => "Bearer {$this->admin}"], $json);
    }
}
