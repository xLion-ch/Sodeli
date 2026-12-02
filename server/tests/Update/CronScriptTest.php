<?php

declare(strict_types=1);

namespace Sodeli\Tests\Update;

use PHPUnit\Framework\TestCase;

/**
 * cron.php, the cron from the command line: the request it hands the loader, and how it ends. The installation's
 * version only says what it was asked (CronAction itself has the API's tests).
 */
final class CronScriptTest extends TestCase
{
    private const string TOKEN = 'a-cron-token-of-the-tests-0123456789';

    private const string BOOTSTRAP = <<<'PHP'
        <?php

        return static fn(string $root): \Closure => static function (): void {
            http_response_code(($_GET['token'] ?? null) === 'a-cron-token-of-the-tests-0123456789' ? 200 : 401);
            echo json_encode([
                'method' => $_SERVER['REQUEST_METHOD'] ?? null,
                'uri' => $_SERVER['REQUEST_URI'] ?? null,
                'host' => $_SERVER['HTTP_HOST'] ?? null,
                'https' => $_SERVER['HTTPS'] ?? null,
                'port' => $_SERVER['SERVER_PORT'] ?? null,
            ], JSON_UNESCAPED_SLASHES);
        };
        PHP;

    private string $work;

    private string $installation;

    protected function setUp(): void
    {
        $this->work = sys_get_temp_dir() . '/sodeli-cron-' . bin2hex(random_bytes(6));
        mkdir($this->work . '/installation', 0o777, true);
        $this->installation = (string) realpath($this->work . '/installation');
        $releases = new FakeReleases($this->work);
        $releases->build('1.0.1', self::BOOTSTRAP);
        $releases->install('1.0.1', $this->installation);
        $this->config(['cron_token' => self::TOKEN]);
    }

    protected function tearDown(): void
    {
        exec('rm -rf ' . escapeshellarg($this->work));
    }

    public function testAsksTheRunningVersionForTheCronAsTheServer(): void
    {
        [$code, $output] = $this->cron('https://sodeli.example.com/');

        self::assertSame(0, $code);
        self::assertSame([
            'method' => 'GET',
            'uri' => '/api/cron?token=' . self::TOKEN,
            'host' => 'sodeli.example.com',
            'https' => 'on',
            'port' => '443',
        ], json_decode($output, true));
    }

    public function testKeepsTheAddressPort(): void
    {
        [$code, $output] = $this->cron('http://localhost:8080');

        self::assertSame(0, $code);
        $request = json_decode($output, true);
        self::assertIsArray($request);
        self::assertSame(['localhost:8080', null, '8080'], [$request['host'], $request['https'], $request['port']]);
    }

    public function testTakesTheTokenByItsOldName(): void
    {
        $this->config(['reminders_token' => self::TOKEN]);

        self::assertSame(0, $this->cron('https://sodeli.example.com')[0]);
    }

    public function testFailsWhenTheServerRefuses(): void
    {
        $this->config(['cron_token' => 'another-token-0123456789']);

        self::assertSame(1, $this->cron('https://sodeli.example.com')[0]);
    }

    public function testFailsWithoutAToken(): void
    {
        $this->config([]);

        self::assertSame(1, $this->cron('https://sodeli.example.com')[0]);
    }

    public function testWantsTheServersAddress(): void
    {
        foreach ([null, 'sodeli.example.com', 'ftp://sodeli.example.com', 'https://sodeli.example.com/sodeli'] as $address) {
            self::assertSame(2, $this->cron($address)[0], (string) $address);
        }
    }

    /** @param array<string, string> $values */
    private function config(array $values): void
    {
        file_put_contents($this->installation . '/config.php', '<?php return ' . var_export($values + ['db' => []], true) . ";\n");
    }

    /** @return array{int, string} cron.php's exit code and output */
    private function cron(?string $address): array
    {
        $command = [PHP_BINARY, '-d', 'display_errors=stderr', $this->installation . '/cron.php'];
        if ($address !== null) {
            $command[] = $address;
        }
        $process = proc_open($command, [1 => ['pipe', 'w'], 2 => ['pipe', 'w']], $pipes, $this->work);
        self::assertIsResource($process);
        $output = (string) stream_get_contents($pipes[1]);
        stream_get_contents($pipes[2]);

        return [proc_close($process), trim($output)];
    }
}
