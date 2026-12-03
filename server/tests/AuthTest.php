<?php

declare(strict_types=1);

namespace Sodeli\Tests;

use Sodeli\Http\Action\LoginAction;

final class AuthTest extends DatabaseTestCase
{
    public function testLogsInANewDeviceWithItsOwnToken(): void
    {
        $setupToken = $this->setUpAdmin();

        $response = $this->login('admin@example.com', 'a long password');

        self::assertSame(200, $response->getStatusCode());
        $json = self::json($response);
        self::assertIsString($json['token']);
        self::assertNotSame($setupToken, $json['token']);
        self::assertSame('admin@example.com', self::array($json['user'])['email']);
        self::assertSame(['Test', 'Laptop'], $this->column('SELECT name FROM devices ORDER BY id'));
    }

    public function testMatchesTheAddressWithoutRegardToCase(): void
    {
        $this->setUpAdmin();

        self::assertSame(200, $this->login(' Admin@Example.com', 'a long password')->getStatusCode());
    }

    public function testRefusesAWrongPasswordAndAnUnknownAddressAlike(): void
    {
        $this->setUpAdmin();

        foreach ([['admin@example.com', 'wrong password'], ['nobody@example.com', 'a long password']] as [$email, $password]) {
            $response = $this->login($email, $password);

            self::assertSame(401, $response->getStatusCode());
            self::assertSame('wrong-credentials', self::json($response)['error']);
        }
    }

    public function testAnswersTheCurrentUser(): void
    {
        $token = $this->setUpAdmin();

        $response = $this->request('GET', '/api/auth/me', ['Authorization' => "Bearer {$token}"]);

        self::assertSame(200, $response->getStatusCode());
        self::assertSame(['id' => 1, 'email' => 'admin@example.com', 'name' => 'Admin', 'isAdmin' => true, 'twoFactor' => false, 'encryption' => ['state' => 'off', 'salt' => null, 'check' => null]], self::json($response)['user']);
    }

    public function testNeedsAValidToken(): void
    {
        $this->setUpAdmin();

        foreach ([[], ['Authorization' => 'Bearer wrong'], ['Authorization' => 'Basic abc']] as $headers) {
            $response = $this->request('GET', '/api/auth/me', $headers);

            self::assertSame(401, $response->getStatusCode());
            self::assertSame('unauthenticated', self::json($response)['error']);
        }
    }

    public function testLogoutEndsOnlyThisDevice(): void
    {
        $first = $this->setUpAdmin();
        $second = self::json($this->login('admin@example.com', 'a long password'))['token'];
        self::assertIsString($second);

        self::assertSame(204, $this->request('POST', '/api/auth/logout', ['Authorization' => "Bearer {$first}"])->getStatusCode());

        self::assertSame(401, $this->request('GET', '/api/auth/me', ['Authorization' => "Bearer {$first}"])->getStatusCode());
        self::assertSame(200, $this->request('GET', '/api/auth/me', ['Authorization' => "Bearer {$second}"])->getStatusCode());
    }

    public function testSlowsDownGuessingOneAccountFromOneAddress(): void
    {
        $this->setUpAdmin();
        for ($i = 0; $i < LoginAction::MAX_FAILURES_PER_ACCOUNT_FROM_ADDRESS; ++$i) {
            self::assertSame(401, $this->login('admin@example.com', "guess {$i}")->getStatusCode());
        }

        // Even the right password, from that address.
        $response = $this->login('admin@example.com', 'a long password');

        self::assertSame(429, $response->getStatusCode());
        self::assertSame('too-many-attempts', self::json($response)['error']);
    }

    public function testAStrangersFailuresDontLockTheOwnerOut(): void
    {
        $this->setUpAdmin();
        for ($i = 0; $i < LoginAction::MAX_FAILURES_PER_ACCOUNT_FROM_ADDRESS; ++$i) {
            $this->login('admin@example.com', "guess {$i}", '198.51.100.7');
        }

        self::assertSame(429, $this->login('admin@example.com', 'a long password', '198.51.100.7')->getStatusCode());
        self::assertSame(200, $this->login('admin@example.com', 'a long password')->getStatusCode());
    }

    public function testSlowsDownGuessingOneAccountFromManyAddresses(): void
    {
        $this->setUpAdmin();
        for ($i = 0; $i < LoginAction::MAX_FAILURES_PER_ACCOUNT; ++$i) {
            $this->login('admin@example.com', "guess {$i}", '10.0.' . intdiv($i, 250) . '.' . ($i % 250));
        }

        self::assertSame(429, $this->login('admin@example.com', 'a long password', '10.1.0.1')->getStatusCode());
        // Other accounts aren't held up.
        self::assertSame(401, $this->login('other@example.com', 'a long password', '10.1.0.1')->getStatusCode());
    }

    public function testSlowsDownGuessingFromOneAddress(): void
    {
        $this->setUpAdmin();
        for ($i = 0; $i < LoginAction::MAX_FAILURES_PER_ADDRESS; ++$i) {
            $this->login("user{$i}@example.com", 'a guess');
        }

        self::assertSame(429, $this->login('admin@example.com', 'a long password')->getStatusCode());
        self::assertSame(200, $this->login('admin@example.com', 'a long password', '10.0.1.1')->getStatusCode());
    }

    public function testCountsAnIpv6AddressByItsSlash64(): void
    {
        $this->setUpAdmin();
        for ($i = 0; $i < LoginAction::MAX_FAILURES_PER_ADDRESS; ++$i) {
            $this->login("user{$i}@example.com", 'a guess', sprintf('2001:db8:1:2::%x', $i + 1));
        }

        self::assertSame(429, $this->login('admin@example.com', 'a long password', '2001:db8:1:2:ffff::1')->getStatusCode());
        self::assertSame(200, $this->login('admin@example.com', 'a long password', '2001:db8:1:3::1')->getStatusCode());
    }

    public function testForgetsAnAccountsFailuresAfterALogin(): void
    {
        $this->setUpAdmin();
        for ($i = 1; $i < LoginAction::MAX_FAILURES_PER_ACCOUNT_FROM_ADDRESS; ++$i) {
            $this->login('admin@example.com', 'a guess');
        }
        $this->login('admin@example.com', 'a long password');

        // Without the login, the second would be the eleventh failure.
        foreach (['a guess', 'another guess'] as $guess) {
            self::assertSame(401, $this->login('admin@example.com', $guess)->getStatusCode());
        }
    }

    public function testSlowsDownGuessingTheSetupCode(): void
    {
        for ($i = 0; $i < 10; ++$i) {
            $this->request('POST', '/api/setup', json: ['code' => "guess {$i}"]);
        }

        $response = $this->request('POST', '/api/setup', json: ['code' => self::INSTALL_CODE]);

        self::assertSame(429, $response->getStatusCode());
    }

    private function login(string $email, string $password, string $address = '192.0.2.1'): \Psr\Http\Message\ResponseInterface
    {
        return $this->request('POST', '/api/auth/login', json: ['email' => $email, 'password' => $password, 'deviceName' => 'Laptop'], server: ['REMOTE_ADDR' => $address]);
    }

    /** @return array<mixed> */
    private static function array(mixed $value): array
    {
        self::assertIsArray($value);

        return $value;
    }
}
