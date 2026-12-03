<?php

declare(strict_types=1);

namespace Sodeli\Tests;

use PHPUnit\Framework\TestCase;
use Psr\Http\Message\ResponseInterface;
use Slim\Psr7\Factory\ServerRequestFactory;
use Sodeli\Config;
use Sodeli\DatabaseConfig;
use Sodeli\Http\AfterResponse;
use Sodeli\Kernel;
use Sodeli\Paths;

/**
 * Runs requests through the whole app, with its root in a temporary folder.
 */
abstract class AppTestCase extends TestCase
{
    protected string $root;

    protected function setUp(): void
    {
        $this->root = sys_get_temp_dir() . '/sodeli-test-' . bin2hex(random_bytes(6));
        mkdir($this->root . '/var', 0o777, true);
        mkdir($this->root . '/ui');
        mkdir($this->root . '/migrations');
    }

    protected function tearDown(): void
    {
        $files = new \RecursiveIteratorIterator(
            new \RecursiveDirectoryIterator($this->root, \FilesystemIterator::SKIP_DOTS),
            \RecursiveIteratorIterator::CHILD_FIRST,
        );
        foreach ($files as $file) {
            assert($file instanceof \SplFileInfo);
            $file->isDir() && !$file->isLink() ? rmdir($file->getPathname()) : unlink($file->getPathname());
        }
        rmdir($this->root);
    }

    /**
     * @param array<string, string> $headers
     * @param array<mixed>|null     $json    the body, as JSON
     * @param array<string, string> $server  server parameters, such as REMOTE_ADDR
     * @param string|null           $body    a raw body, instead of $json: JSON unless the headers name another type
     */
    protected function request(string $method, string $path, array $headers = [], ?array $json = null, array $server = [], ?string $body = null): ResponseInterface
    {
        $request = (new ServerRequestFactory())->createServerRequest($method, 'https://sodeli.test' . $path, $server);
        foreach ($headers as $name => $value) {
            $request = $request->withHeader($name, $value);
        }
        if ($json !== null) {
            $request->getBody()->write(json_encode($json, JSON_THROW_ON_ERROR));
            $request = $request->withHeader('Content-Type', 'application/json');
        }
        if ($body !== null) {
            $request->getBody()->write($body);
            $request->getBody()->rewind();
            if (!$request->hasHeader('Content-Type')) {
                $request = $request->withHeader('Content-Type', 'application/json');
            }
        }

        $app = $this->installer()
            ? Kernel::createInstaller($this->paths(), $this->definitions())
            : Kernel::create($this->config(), $this->paths(), $this->definitions());
        $response = $app->handle($request);
        // As bootstrap.php does once the answer is out.
        $after = $app->getContainer()->get(AfterResponse::class);
        if ($after instanceof AfterResponse) {
            $after->run();
        }

        return $response;
    }

    /** Whether the requests go to the installer, as without config.php. */
    protected function installer(): bool
    {
        return false;
    }

    protected function paths(): Paths
    {
        return new Paths($this->root);
    }

    /** The install code's file the server made, or null. */
    protected function installCodeFile(): ?string
    {
        return $this->paths()->installCodes()[0] ?? null;
    }

    protected function config(): Config
    {
        // No test here reaches the database: the connection is made only when something asks for it.
        return new Config(false, new DatabaseConfig('127.0.0.1', 1, 'none', 'none', 'none'));
    }

    /** @return array<string, mixed> */
    protected function definitions(): array
    {
        return [];
    }

    /** @return array<mixed> */
    protected static function json(ResponseInterface $response): array
    {
        $data = json_decode((string) $response->getBody(), true, flags: JSON_THROW_ON_ERROR);
        self::assertIsArray($data);

        return $data;
    }
}
