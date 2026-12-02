<?php

declare(strict_types=1);

namespace Sodeli\Tests;

final class HealthTest extends AppTestCase
{
    public function testReportsDevWithoutAVersionFile(): void
    {
        $response = $this->request('GET', '/api/health');

        self::assertSame(200, $response->getStatusCode());
        self::assertSame(['status' => 'ok', 'version' => 'dev', 'api' => \Sodeli\Api::LEVEL], self::json($response));
        self::assertSame('nosniff', $response->getHeaderLine('X-Content-Type-Options'));
        self::assertSame("default-src 'none'; frame-ancestors 'none'", $response->getHeaderLine('Content-Security-Policy'));
    }

    public function testReportsTheInstalledVersion(): void
    {
        file_put_contents($this->root . '/VERSION', "0.1.42\n");

        self::assertSame('0.1.42', self::json($this->request('GET', '/api/health'))['version']);
    }

    public function testAnswersUnknownApiPathsWithJson404(): void
    {
        $response = $this->request('GET', '/api/nothing-here');

        self::assertSame(404, $response->getStatusCode());
        self::assertStringStartsWith('application/json', $response->getHeaderLine('Content-Type'));
    }
}
