<?php

declare(strict_types=1);

namespace Sodeli\Tests;

use Psr\Http\Message\ResponseInterface;
use Sodeli\Account\Totp;

final class PasskeysTest extends DatabaseTestCase
{
    private string $token;

    protected function setUp(): void
    {
        parent::setUp();
        $this->token = $this->setUpAdmin();
    }

    public function testAddsAPasskeyAfterThePassword(): void
    {
        self::assertSame(403, $this->auth('POST', '/api/passkeys/options', ['password' => 'wrong'])->getStatusCode());

        $this->register(new SoftAuthenticator(), 'MacBook');

        $passkeys = self::json($this->auth('GET', '/api/passkeys'))['passkeys'];
        self::assertIsArray($passkeys);
        self::assertIsArray($passkeys[0]);
        self::assertSame('MacBook', $passkeys[0]['name']);
        self::assertNull($passkeys[0]['lastUsedAt']);
    }

    public function testAsksForAVerifiedDiscoverablePasskeyWithoutAttestation(): void
    {
        $options = $this->options();

        self::assertSame('sodeli.test', self::array($options['rp'])['id']);
        self::assertSame(['userVerification' => 'required', 'residentKey' => 'required', 'requireResidentKey' => true], self::array($options['authenticatorSelection']));
        self::assertSame('none', $options['attestation']);
        self::assertArrayNotHasKey('extensions', $options);
    }

    public function testLogsInWithAPasskeyAlone(): void
    {
        $authenticator = new SoftAuthenticator();
        $this->register($authenticator);

        $response = $this->login($authenticator);

        self::assertSame(200, $response->getStatusCode(), (string) $response->getBody());
        self::assertSame('admin@example.com', self::array(self::json($response)['user'])['email']);
        $device = self::json($response)['token'];
        self::assertIsString($device);
        self::assertSame(200, $this->request('GET', '/api/auth/me', ['Authorization' => "Bearer {$device}"])->getStatusCode());
    }

    public function testUsesAChallengeOnce(): void
    {
        $authenticator = new SoftAuthenticator();
        $this->register($authenticator);
        $start = self::json($this->request('POST', '/api/auth/passkey/options', json: []));
        $credential = $authenticator->get(self::array($start['options']));
        $body = ['challenge' => $start['challenge'], 'credential' => $credential, 'deviceName' => 'Laptop'];

        self::assertSame(200, $this->request('POST', '/api/auth/passkey', json: $body)->getStatusCode());
        self::assertSame('passkey-failed', self::json($this->request('POST', '/api/auth/passkey', json: $body))['error']);
    }

    public function testRefusesAnUnknownPasskey(): void
    {
        $this->register(new SoftAuthenticator());

        self::assertSame(401, $this->login(new SoftAuthenticator())->getStatusCode());
    }

    public function testRefusesAnotherSitesOrigin(): void
    {
        $authenticator = new SoftAuthenticator();
        $authenticator->origin = 'https://evil.example';
        $start = self::json($this->auth('POST', '/api/passkeys/options', ['password' => 'a long password']));
        $created = $this->auth('POST', '/api/passkeys', ['challenge' => $start['challenge'], 'name' => 'Key', 'credential' => $authenticator->create(self::array($start['options']))]);
        self::assertSame('passkey-failed', self::json($created)['error']);

        $authenticator->origin = 'https://sodeli.test';
        $this->register($authenticator);
        $authenticator->origin = 'https://evil.example';
        self::assertSame(401, $this->login($authenticator)->getStatusCode());
    }

    public function testServesAsTheSecondStepAfterThePassword(): void
    {
        $authenticator = new SoftAuthenticator();
        $this->register($authenticator);
        $secret = self::json($this->auth('POST', '/api/auth/two-factor/setup', ['password' => 'a long password']))['secret'];
        self::assertIsString($secret);
        $this->auth('POST', '/api/auth/two-factor/enable', ['code' => Totp::code($secret, Totp::step(time()))]);
        $ticket = self::json($this->request('POST', '/api/auth/login', json: ['email' => 'admin@example.com', 'password' => 'a long password', 'deviceName' => 'Phone']))['ticket'];
        self::assertIsString($ticket);

        $response = $this->login($authenticator, $ticket);

        self::assertSame(200, $response->getStatusCode(), (string) $response->getBody());
        self::assertSame('ticket-invalid', self::json($this->request('POST', '/api/auth/login/code', json: ['ticket' => $ticket, 'code' => '123456', 'deviceName' => 'Phone']))['error']);
    }

    public function testHandsALoginOverToTheDesktopAppWithItsVerifier(): void
    {
        $authenticator = new SoftAuthenticator();
        $this->register($authenticator);
        $verifier = 'the-desktop-apps-secret-verifier-of-43-chars';
        $challenge = rtrim(strtr(base64_encode(hash('sha256', $verifier, true)), '+/', '-_'), '=');
        $start = self::json($this->request('POST', '/api/auth/passkey/options', json: []));

        $browser = $this->request('POST', '/api/auth/passkey', json: [
            'challenge' => $start['challenge'],
            'credential' => $authenticator->get(self::array($start['options'])),
            'handoff' => $challenge,
        ]);

        self::assertSame(200, $browser->getStatusCode(), (string) $browser->getBody());
        self::assertArrayNotHasKey('token', self::json($browser));
        $code = self::json($browser)['code'];
        self::assertIsString($code);
        // No device for the browser.
        self::assertCount(1, $this->column('SELECT id FROM devices'));

        $app = $this->request('POST', '/api/auth/handoff', json: ['code' => $code, 'verifier' => $verifier, 'deviceName' => 'Sodeli · macOS']);

        self::assertSame(200, $app->getStatusCode(), (string) $app->getBody());
        self::assertIsString(self::json($app)['token']);
        self::assertSame(['Test', 'Sodeli · macOS'], $this->column('SELECT name FROM devices ORDER BY id'));
        // Once only.
        self::assertSame(401, $this->request('POST', '/api/auth/handoff', json: ['code' => $code, 'verifier' => $verifier, 'deviceName' => 'X'])->getStatusCode());
    }

    public function testAHandoffCodeNeedsTheVerifierAndThenIsGone(): void
    {
        $authenticator = new SoftAuthenticator();
        $this->register($authenticator);
        $verifier = 'the-desktop-apps-secret-verifier-of-43-chars';
        $challenge = rtrim(strtr(base64_encode(hash('sha256', $verifier, true)), '+/', '-_'), '=');
        $start = self::json($this->request('POST', '/api/auth/passkey/options', json: []));
        $code = self::json($this->request('POST', '/api/auth/passkey', json: [
            'challenge' => $start['challenge'],
            'credential' => $authenticator->get(self::array($start['options'])),
            'handoff' => $challenge,
        ]))['code'];

        $wrong = $this->request('POST', '/api/auth/handoff', json: ['code' => $code, 'verifier' => 'stolen link, no verifier', 'deviceName' => 'X']);
        $right = $this->request('POST', '/api/auth/handoff', json: ['code' => $code, 'verifier' => $verifier, 'deviceName' => 'X']);

        self::assertSame('handoff-invalid', self::json($wrong)['error']);
        self::assertSame(401, $right->getStatusCode());
    }

    public function testRemovesAPasskey(): void
    {
        $authenticator = new SoftAuthenticator();
        $this->register($authenticator);
        $id = $this->column('SELECT id FROM passkeys')[0];
        self::assertIsNumeric($id);

        self::assertSame(204, $this->auth('DELETE', "/api/passkeys/{$id}")->getStatusCode());

        self::assertSame(401, $this->login($authenticator)->getStatusCode());
    }

    private function register(SoftAuthenticator $authenticator, string $name = 'Key'): void
    {
        $start = self::json($this->auth('POST', '/api/passkeys/options', ['password' => 'a long password']));
        $response = $this->auth('POST', '/api/passkeys', [
            'challenge' => $start['challenge'],
            'name' => $name,
            'credential' => $authenticator->create(self::array($start['options'])),
        ]);
        self::assertSame(201, $response->getStatusCode(), (string) $response->getBody());
    }

    private function login(SoftAuthenticator $authenticator, ?string $ticket = null): ResponseInterface
    {
        $start = self::json($this->request('POST', '/api/auth/passkey/options', json: $ticket === null ? [] : ['ticket' => $ticket]));

        return $this->request('POST', '/api/auth/passkey', json: [
            'challenge' => $start['challenge'],
            'credential' => $authenticator->get(self::array($start['options'])),
            'deviceName' => 'Laptop',
        ] + ($ticket === null ? [] : ['ticket' => $ticket]));
    }

    /** @return array<mixed> */
    private function options(): array
    {
        return self::array(self::json($this->auth('POST', '/api/passkeys/options', ['password' => 'a long password']))['options']);
    }

    /** @param array<mixed>|null $json */
    private function auth(string $method, string $path, ?array $json = null): ResponseInterface
    {
        return $this->request($method, $path, ['Authorization' => "Bearer {$this->token}"], $json);
    }

    /** @return array<mixed> */
    private static function array(mixed $value): array
    {
        self::assertIsArray($value);

        return $value;
    }
}
