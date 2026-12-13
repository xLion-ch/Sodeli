<?php

declare(strict_types=1);

namespace Sodeli\Tests;

use Psr\Http\Message\ResponseInterface;
use Sodeli\Account\SecretKey;
use Sodeli\Account\Totp;
use Sodeli\Config;
use Sodeli\DatabaseConfig;
use Sodeli\Http\Action\LoginCodeAction;
use Sodeli\Mail\MailTransport;
use Sodeli\MailConfig;

final class TwoFactorTest extends DatabaseTestCase
{
    private string $token;
    private FakeMailTransport $mail;

    protected function setUp(): void
    {
        $this->mail = new FakeMailTransport();
        parent::setUp();
        $this->token = $this->setUpAdmin();
    }

    protected function config(): Config
    {
        return new Config(false, new DatabaseConfig('127.0.0.1', 1, 'none', 'none', 'none'), mail: new MailConfig('sodeli@example.com'));
    }

    protected function definitions(): array
    {
        return [...parent::definitions(), MailTransport::class => $this->mail];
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

    public function testWrongCodesCountByAccountForADayToo(): void
    {
        $secret = $this->enable();
        $key = hash('sha256', 'login-code:' . $this->adminId());
        $insert = $this->pdo->prepare('INSERT INTO throttle (key_hash, attempted_at) VALUES (?, UTC_TIMESTAMP() - INTERVAL 2 HOUR)');
        for ($i = 0; $i < LoginCodeAction::MAX_FAILURES_PER_ACCOUNT_PER_DAY; ++$i) {
            $insert->execute([$key]);
        }

        $response = $this->code($this->ticket(), Totp::code($secret, Totp::step(time()) + 1));

        self::assertSame(429, $response->getStatusCode());
    }

    public function testAWrongCodeAfterTheRightPasswordTellsTheOwnerOnceAnHour(): void
    {
        $this->enable();

        $this->code($this->ticket(), '000000');
        $this->code($this->ticket(), '000001');

        self::assertCount(1, $this->mail->sent);
        self::assertSame('admin@example.com', $this->mail->sent[0]->to);
        self::assertStringContainsString('password', $this->mail->sent[0]->subject);
        self::assertStringNotContainsString('http', $this->mail->sent[0]->body);
    }

    public function testTurnsOffWithThePassword(): void
    {
        $this->enable();

        self::assertSame(403, $this->post('disable', ['password' => 'wrong'])->getStatusCode());
        self::assertSame(204, $this->post('disable', ['password' => 'a long password'])->getStatusCode());

        self::assertIsString(self::json($this->login())['token']);
        self::assertSame([], $this->column('SELECT id FROM recovery_codes'));
    }

    public function testKeepsTheSecretSealedWithTheServersKey(): void
    {
        $secret = $this->enable();

        $statement = $this->pdo->query('SELECT totp_secret, totp_sealed FROM users WHERE id = ' . $this->adminId());
        self::assertNotFalse($statement);
        $row = $statement->fetch(\PDO::FETCH_ASSOC);
        self::assertIsArray($row);
        self::assertNull($row['totp_secret']);
        self::assertIsString($row['totp_sealed']);
        self::assertStringNotContainsString($secret, $row['totp_sealed']);
        self::assertSame($secret, SecretKey::load($this->paths())->open($row['totp_sealed']));
    }

    public function testSealsASecretAServerBeforeKeptInTheClear(): void
    {
        $secret = $this->enable();
        $this->pdo->exec("UPDATE users SET totp_secret = '{$secret}', totp_sealed = NULL");

        $login = $this->code($this->ticket(), Totp::code($secret, Totp::step(time()) + 1));

        self::assertSame(200, $login->getStatusCode(), (string) $login->getBody());
        self::assertSame([null], $this->column('SELECT totp_secret FROM users WHERE id = ' . $this->adminId()));
    }

    public function testLeavesTheRecoveryCodesWhenTheKeyCantOpenTheSecret(): void
    {
        $secret = self::json($this->post('setup', ['password' => 'a long password']))['secret'];
        self::assertIsString($secret);
        $codes = self::json($this->post('enable', ['code' => Totp::code($secret, Totp::step(time()))]))['recoveryCodes'];
        self::assertIsArray($codes);
        self::assertIsString($codes[0]);
        // As after a restore that didn't bring the backup's key.
        file_put_contents($this->paths()->secretKey(), base64_encode(random_bytes(32)));

        self::assertSame('wrong-code', self::json($this->code($this->ticket(), Totp::code($secret, Totp::step(time()) + 1)))['error']);
        self::assertSame(200, $this->code($this->ticket(), $codes[0])->getStatusCode());
    }

    /** @return string the secret */
    private function enable(): string
    {
        $secret = self::json($this->post('setup', ['password' => 'a long password']))['secret'];
        self::assertIsString($secret);
        self::assertSame(200, $this->post('enable', ['code' => Totp::code($secret, Totp::step(time()))])->getStatusCode());

        return $secret;
    }

    private function adminId(): int
    {
        $id = $this->column("SELECT id FROM users WHERE email = 'admin@example.com'")[0];
        self::assertIsNumeric($id);

        return (int) $id;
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
