<?php

declare(strict_types=1);

namespace Sodeli\Tests;

final class DeployMigrateTest extends AppTestCase
{
    public function testIsNotFoundWithoutADeploy(): void
    {
        $response = $this->request('POST', '/api/deploy/migrate', ['Authorization' => 'Bearer anything']);

        self::assertSame(404, $response->getStatusCode());
    }

    public function testRefusesAWrongTokenAndForgetsTheRightOne(): void
    {
        file_put_contents($this->root . '/var/deploy-token', hash('sha256', 'right'));

        $response = $this->request('POST', '/api/deploy/migrate', ['Authorization' => 'Bearer wrong']);

        self::assertSame(403, $response->getStatusCode());
        self::assertFileDoesNotExist($this->root . '/var/deploy-token');
        // Once checked, a token is gone, so even the right one finds nothing.
        $retry = $this->request('POST', '/api/deploy/migrate', ['Authorization' => 'Bearer right']);
        self::assertSame(404, $retry->getStatusCode());
    }

    public function testRefusesAMissingToken(): void
    {
        file_put_contents($this->root . '/var/deploy-token', hash('sha256', 'right'));

        self::assertSame(403, $this->request('POST', '/api/deploy/migrate')->getStatusCode());
    }
}
