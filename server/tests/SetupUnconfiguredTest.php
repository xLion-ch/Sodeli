<?php

declare(strict_types=1);

namespace Sodeli\Tests;

use Sodeli\Config;
use Sodeli\DatabaseConfig;

final class SetupUnconfiguredTest extends DatabaseTestCase
{
    protected function config(): Config
    {
        return new Config(false, new DatabaseConfig('127.0.0.1', 1, 'none', 'none', 'none'), null);
    }

    public function testRefusesSetupWithoutACode(): void
    {
        self::assertSame(['needed' => true, 'configured' => false], self::json($this->request('GET', '/api/setup')));

        $response = $this->request('POST', '/api/setup', json: ['code' => '']);

        self::assertSame(403, $response->getStatusCode());
        self::assertSame('setup-not-configured', self::json($response)['error']);
    }
}
