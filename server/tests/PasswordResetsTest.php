<?php

declare(strict_types=1);

namespace Sodeli\Tests;

use Psr\Http\Message\ResponseInterface;
use Sodeli\Account\PasswordResets;
use Sodeli\Config;
use Sodeli\DatabaseConfig;
use Sodeli\Http\Action\ResetRequestAction;
use Sodeli\Mail\MailTransport;
use Sodeli\MailConfig;

final class PasswordResetsTest extends DatabaseTestCase
{
    private FakeMailTransport $mail;
    private bool $mailOn = true;
    private string $admin;
    /** @var array{id: int, token: string} */
    private array $grace;

    protected function setUp(): void
    {
        $this->mail = new FakeMailTransport();
        parent::setUp();
        $this->admin = $this->setUpAdmin();
        $this->grace = $this->setUpUser($this->admin, 'grace@example.com', 'Grace');
    }

    protected function config(): Config
    {
        return new Config(false, new DatabaseConfig('127.0.0.1', 1, 'none', 'none', 'none'), mail: $this->mailOn ? new MailConfig('sodeli@example.com') : null);
    }

    protected function definitions(): array
    {
        return [...parent::definitions(), MailTransport::class => $this->mail];
    }

    public function testTheAdminsLinkSetsANewPasswordAndLogsOutEveryDevice(): void
    {
        $refused = $this->as($this->admin, 'POST', "/api/admin/users/{$this->grace['id']}/reset-link");
        self::assertSame(403, $refused->getStatusCode());
        self::assertSame('confirm-needed', self::json($refused)['error']);
        $this->confirm();

        $token = $this->resetLink($this->grace['id']);

        self::assertSame(['name' => 'Grace', 'email' => 'grace@example.com'], self::json($this->request('GET', "/api/reset/{$token}")));
        self::assertSame('password', self::json($this->request('POST', "/api/reset/{$token}", json: ['password' => 'short']))['field']);
        self::assertSame(204, $this->request('POST', "/api/reset/{$token}", json: ['password' => 'a brand new password'])->getStatusCode());
        self::assertSame(401, $this->as($this->grace['token'], 'GET', '/api/auth/me')->getStatusCode());
        self::assertSame(401, $this->login('grace@example.com', 'another long password')->getStatusCode());
        self::assertSame(200, $this->login('grace@example.com', 'a brand new password')->getStatusCode());
        // Once.
        self::assertSame('reset-invalid', self::json($this->request('GET', "/api/reset/{$token}"))['error']);
        self::assertSame(404, $this->request('POST', "/api/reset/{$token}", json: ['password' => 'yet another password'])->getStatusCode());
    }

    public function testALinkIsTheAdminsForOthersAndLastsADay(): void
    {
        $this->confirm();
        $first = $this->resetLink($this->grace['id']);
        $second = $this->resetLink($this->grace['id']);

        self::assertSame(404, $this->request('GET', "/api/reset/{$first}")->getStatusCode());
        self::assertSame(200, $this->request('GET', "/api/reset/{$second}")->getStatusCode());
        self::assertSame('self', self::json($this->as($this->admin, 'POST', '/api/admin/users/1/reset-link'))['error']);
        self::assertSame(404, $this->as($this->admin, 'POST', '/api/admin/users/99/reset-link')->getStatusCode());
        self::assertSame(403, $this->as($this->grace['token'], 'POST', '/api/admin/users/1/reset-link')->getStatusCode());

        $this->pdo->exec('UPDATE password_resets SET expires_at = UTC_TIMESTAMP() - INTERVAL 1 SECOND');
        self::assertSame(404, $this->request('GET', "/api/reset/{$second}")->getStatusCode());
    }

    public function testAnEmailedCodeSetsANewPassword(): void
    {
        self::assertTrue(self::json($this->request('GET', '/api/setup'))['resetByEmail']);
        self::assertSame(204, $this->requestCode('nobody@example.com')->getStatusCode());
        self::assertCount(0, $this->mail->sent);

        self::assertSame(204, $this->requestCode('Grace@Example.com')->getStatusCode());
        self::assertCount(1, $this->mail->sent);
        self::assertSame('grace@example.com', $this->mail->sent[0]->to);
        self::assertStringNotContainsString('http', $this->mail->sent[0]->body);
        $code = $this->codeOf($this->mail->sent[0]->body);

        $wrong = $this->resetWithCode('grace@example.com', 'aaaaa-aaaaa');
        self::assertSame(401, $wrong->getStatusCode());
        self::assertSame(['wrong-code', 'code'], [self::json($wrong)['error'], self::json($wrong)['field']]);
        self::assertSame(401, $this->resetWithCode('nobody@example.com', $code)->getStatusCode());
        self::assertSame(204, $this->resetWithCode('grace@example.com', strtoupper(str_replace('-', ' ', $code)))->getStatusCode());

        self::assertSame(401, $this->as($this->grace['token'], 'GET', '/api/auth/me')->getStatusCode());
        self::assertSame(200, $this->login('grace@example.com', 'a brand new password')->getStatusCode());
        self::assertSame(401, $this->resetWithCode('grace@example.com', $code)->getStatusCode());
    }

    public function testACodeGoesAfterTooManyWrongTries(): void
    {
        $this->requestCode('grace@example.com');
        $code = $this->codeOf($this->mail->sent[0]->body);
        for ($i = 0; $i < PasswordResets::MAX_CODE_FAILURES; ++$i) {
            $this->resetWithCode('grace@example.com', "wrong-{$i}");
        }

        self::assertSame(401, $this->resetWithCode('grace@example.com', $code)->getStatusCode());
        self::assertSame(200, $this->login('grace@example.com', 'another long password')->getStatusCode());
    }

    public function testFloodsNeitherAnInboxNorTheServer(): void
    {
        for ($i = 0; $i < ResetRequestAction::MAX_PER_ACCOUNT + 2; ++$i) {
            self::assertSame(204, $this->requestCode('grace@example.com', "10.0.0.{$i}")->getStatusCode());
        }
        self::assertCount(ResetRequestAction::MAX_PER_ACCOUNT, $this->mail->sent);

        for ($i = 0; $i < ResetRequestAction::MAX_PER_ADDRESS; ++$i) {
            $this->requestCode("someone{$i}@example.com");
        }
        self::assertSame(429, $this->requestCode('someone@example.com')->getStatusCode());
    }

    public function testNeedsEmailsForCodes(): void
    {
        $this->mailOn = false;

        self::assertFalse(self::json($this->request('GET', '/api/setup'))['resetByEmail']);
        $response = $this->requestCode('grace@example.com');
        self::assertSame(404, $response->getStatusCode());
        self::assertSame('mail-off', self::json($response)['error']);
    }

    private function confirm(): void
    {
        self::assertSame(204, $this->as($this->admin, 'POST', '/api/auth/confirm', ['password' => 'a long password'])->getStatusCode());
    }

    private function resetLink(int $userId): string
    {
        $response = $this->as($this->admin, 'POST', "/api/admin/users/{$userId}/reset-link");
        self::assertSame(201, $response->getStatusCode(), (string) $response->getBody());
        $body = self::json($response);
        self::assertIsString($body['url']);
        self::assertIsString($body['expiresAt']);
        self::assertStringStartsWith('https://sodeli.test/reset/', $body['url']);

        return basename($body['url']);
    }

    private function requestCode(string $email, string $address = '192.0.2.1'): ResponseInterface
    {
        return $this->request('POST', '/api/auth/reset', json: ['email' => $email], server: ['REMOTE_ADDR' => $address]);
    }

    private function resetWithCode(string $email, string $code): ResponseInterface
    {
        return $this->request('POST', '/api/auth/reset/code', json: ['email' => $email, 'code' => $code, 'password' => 'a brand new password']);
    }

    private function codeOf(string $body): string
    {
        $code = preg_match('/\b([a-z2-9]{5}-[a-z2-9]{5})\b/', $body, $match) === 1 ? $match[1] : null;
        self::assertIsString($code, $body);

        return $code;
    }

    /** @param array<string, mixed>|null $json */
    private function as(string $token, string $method, string $path, ?array $json = null): ResponseInterface
    {
        return $this->request($method, $path, ['Authorization' => "Bearer {$token}"], $json);
    }

    private function login(string $email, string $password): ResponseInterface
    {
        return $this->request('POST', '/api/auth/login', json: ['email' => $email, 'password' => $password, 'deviceName' => 'Phone']);
    }
}
