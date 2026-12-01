<?php

declare(strict_types=1);

namespace Sodeli\Tests;

use Psr\Http\Message\ResponseInterface;
use Sodeli\Account\Totp;

final class TwoFactorTest extends DatabaseTestCase
{
    private string $token;

    protected function setUp(): void
    {
        parent::setUp();
        $this->token = $this->setUpAdmin();
    }

    public function testTurnsOnWithACodeFromTheApp(): void
    {
        $setup = $this->post('setup', ['password' => 'a long password']);
        self::assertSame(200, $setup->getStatusCode());
        $secret = self::json($setup)['secret'];
        self::assertIsString($secret);
        self::assertSame(Totp::uri($secret, 'admin@example.com'), self::json($setup)['uri']);

        self::assertSame('wrong-code', self::json($this->post('enable', ['code' => '000000']))['error'] ?? null);
        $enabled = $this->post('enable', ['code' => Totp::code($secret, Totp::step(time()))]);

        self::assertSame(200, $enabled->getStatusCode());
        $codes = self::json($enabled)['recoveryCodes'];
        self::assertIsArray($codes);
        self::assertCount(10, $codes);
        self::assertIsString($codes[0]);
        self::assertMatchesRegularExpression('/^[a-z2-9]{5}-[a-z2-9]{5}$/', $codes[0]);
        self::assertSame(['enabled' => true, 'recoveryCodesLeft' => 10], self::json($this->auth('GET', '/api/auth/two-factor')));
        $user = self::json($this->auth('GET', '/api/auth/me'))['user'];
        self::assertIsArray($user);
        self::assertTrue($user['twoFactor']);
    }

    public function testNeedsThePasswordToBegin(): void
    {
        $response = $this->post('setup', ['password' => 'wrong']);

        self::assertSame(403, $response->getStatusCode());
        self::assertSame(['wrong-password', 'password'], [self::json($response)['error'], self::json($response)['field']]);
    }

    public function testLogsInWithAnOtpAfterThePassword(): void
    {
        $secret = $this->enable();

        $first = $this->login();
        self::assertSame(200, $first->getStatusCode());
        self::assertTrue(self::json($first)['twoFactor']);
        self::assertArrayNotHasKey('token', self::json($first));
        $ticket = self::json($first)['ticket'];
        self::assertIsString($ticket);

        // The code that turned it on was used up; a code of the next step works.
        $code = Totp::code($secret, Totp::step(time()) + 1);
        $second = $this->code($ticket, $code);

        self::assertSame(200, $second->getStatusCode(), (string) $second->getBody());
        self::assertIsString(self::json($second)['token']);
        // A ticket works once.
        self::assertSame('ticket-invalid', self::json($this->code($ticket, $code))['error']);
    }

    public function testAcceptsEachRecoveryCodeOnce(): void
    {
        $this->enable();
        $codes = self::json($this->post('recovery-codes', ['password' => 'a long password']))['recoveryCodes'] ?? null;
        self::assertIsArray($codes);
        self::assertIsString($codes[3]);
        $code = strtoupper(str_replace('-', ' ', $codes[3]));

        self::assertSame(200, $this->code($this->ticket(), $code)->getStatusCode());
        self::assertSame('wrong-code', self::json($this->code($this->ticket(), $code))['error']);
        self::assertSame(9, self::json($this->auth('GET', '/api/auth/two-factor'))['recoveryCodesLeft']);
    }

    public function testATicketTakesFiveWrongCodes(): void
    {
        $this->enable();
        $ticket = $this->ticket();
        for ($i = 0; $i < 5; ++$i) {
            self::assertSame('wrong-code', self::json($this->code($ticket, "00000{$i}"))['error']);
        }

        self::assertSame('ticket-invalid', self::json($this->code($ticket, '000009'))['error']);
    }

    public function testWrongCodesCountByAccountAcrossTickets(): void
    {
        $secret = $this->enable();
        for ($i = 0; $i < 10; ++$i) {
            $this->code($this->ticket(), sprintf('%06d', $i));
        }

        $response = $this->code($this->ticket(), Totp::code($secret, Totp::step(time()) + 1));

        self::assertSame(429, $response->getStatusCode());
    }

    public function testTurnsOffWithThePassword(): void
    {
        $this->enable();

        self::assertSame(403, $this->post('disable', ['password' => 'wrong'])->getStatusCode());
        self::assertSame(204, $this->post('disable', ['password' => 'a long password'])->getStatusCode());

        self::assertIsString(self::json($this->login())['token']);
        self::assertSame([], $this->column('SELECT id FROM recovery_codes'));
    }

    /** @return string the secret */
    private function enable(): string
    {
        $secret = self::json($this->post('setup', ['password' => 'a long password']))['secret'];
        self::assertIsString($secret);
        self::assertSame(200, $this->post('enable', ['code' => Totp::code($secret, Totp::step(time()))])->getStatusCode());

        return $secret;
    }

    private function ticket(): string
    {
        $ticket = self::json($this->login())['ticket'];
        self::assertIsString($ticket);

        return $ticket;
    }

    private function login(): ResponseInterface
    {
        return $this->request('POST', '/api/auth/login', json: ['email' => 'admin@example.com', 'password' => 'a long password', 'deviceName' => 'Phone']);
    }

    private function code(string $ticket, string $code): ResponseInterface
    {
        return $this->request('POST', '/api/auth/login/code', json: ['ticket' => $ticket, 'code' => $code, 'deviceName' => 'Phone']);
    }

    /** @param array<mixed> $json */
    private function post(string $step, array $json): ResponseInterface
    {
        return $this->auth('POST', "/api/auth/two-factor/{$step}", $json);
    }

    /** @param array<mixed>|null $json */
    private function auth(string $method, string $path, ?array $json = null): ResponseInterface
    {
        return $this->request($method, $path, ['Authorization' => "Bearer {$this->token}"], $json);
    }
}
