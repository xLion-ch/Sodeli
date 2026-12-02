<?php

declare(strict_types=1);

namespace Sodeli\Tests\Update;

use PHPUnit\Framework\TestCase;

/** install/sodeli-install.php, uploaded alone, as PHP's built-in server runs it, from a feed of the tests' own. */
final class InstallScriptTest extends TestCase
{
    private string $work;

    private FakeReleases $releases;

    /** @var resource|null */
    private $server;

    protected function setUp(): void
    {
        $this->work = sys_get_temp_dir() . '/sodeli-install-' . bin2hex(random_bytes(6));
        mkdir($this->work, 0o777, true);
        $this->work = (string) realpath($this->work);
        $this->releases = new FakeReleases($this->work . '/releases');
        $this->releases->publish('1.0.2');
    }

    protected function tearDown(): void
    {
        if (is_resource($this->server)) {
            proc_terminate($this->server);
            proc_close($this->server);
        }
        exec('rm -rf ' . escapeshellarg($this->work));
    }

    public function testInstallsIntoItsOwnFolderAndDeletesItself(): void
    {
        $root = $this->work . '/site';
        mkdir($root);
        copy(dirname(__DIR__, 2) . '/install/sodeli-install.php', "{$root}/sodeli-install.php");
        file_put_contents("{$root}/.htaccess", "# the host's\n");

        $this->serve($root, $this->releases->publicKey);

        self::assertStringContainsString('href="?step=start"', $this->get('/sodeli-install.php')['body']);
        self::assertSame('/', $this->install());
        self::assertFileExists("{$root}/versions/1.0.2/bootstrap.php");
        self::assertFileExists("{$root}/public/index.php");
        self::assertFileExists("{$root}/config.example.php");
        self::assertSame("# the host's\n", file_get_contents("{$root}/.htaccess.before-sodeli"));
        self::assertFileDoesNotExist("{$root}/sodeli-install.php");
        self::assertDirectoryDoesNotExist("{$root}/.sodeli-install");
    }

    public function testInstallsIntoTheFolderAbovePublic(): void
    {
        $root = $this->work . '/site';
        mkdir("{$root}/public", 0o777, true);
        copy(dirname(__DIR__, 2) . '/install/sodeli-install.php', "{$root}/public/sodeli-install.php");

        $this->serve("{$root}/public", $this->releases->publicKey);

        self::assertSame('/', $this->install());
        self::assertFileExists("{$root}/versions/1.0.2/VERSION");
        self::assertFileExists("{$root}/public/index.php");
        self::assertFileDoesNotExist("{$root}/public/sodeli-install.php");
    }

    public function testRefusesAReleaseSignedWithAnotherKey(): void
    {
        $root = $this->work . '/site';
        mkdir($root);
        copy(dirname(__DIR__, 2) . '/install/sodeli-install.php', "{$root}/sodeli-install.php");

        $this->serve($root, base64_encode(sodium_crypto_sign_publickey(sodium_crypto_sign_keypair())));

        self::assertStringContainsString("isn&#039;t signed with Sodeli&#039;s key", $this->get('/sodeli-install.php?step=start')['body']);
        self::assertDirectoryDoesNotExist("{$root}/versions");
        self::assertFileExists("{$root}/sodeli-install.php");
    }

    /** Starts, then follows the page's refreshes until it sends the browser on; answers where to. */
    private function install(): ?string
    {
        $response = $this->get('/sodeli-install.php?step=start');
        for ($i = 0; $i < 50 && $response['location'] === null; $i++) {
            self::assertStringContainsString('url=?step=continue', $response['body'], $response['body']);
            $response = $this->get('/sodeli-install.php?step=continue');
        }

        return $response['location'];
    }

    private function serve(string $root, string $key): void
    {
        $socket = stream_socket_server('tcp://127.0.0.1:0');
        self::assertIsResource($socket);
        $port = (int) substr((string) stream_socket_get_name($socket, false), strrpos((string) stream_socket_get_name($socket, false), ':') + 1);
        fclose($socket);
        $this->port = $port;
        $environment = ['SODELI_UPDATE_FEED' => 'file://' . $this->releases->feed, 'SODELI_UPDATE_KEY' => $key, 'PATH' => (string) getenv('PATH')];
        $this->server = proc_open([PHP_BINARY, '-S', "127.0.0.1:{$port}", '-t', $root], [1 => ['file', '/dev/null', 'w'], 2 => ['file', '/dev/null', 'w']], $pipes, $root, $environment) ?: null;
        for ($i = 0; $i < 50 && @fsockopen('127.0.0.1', $port) === false; $i++) {
            usleep(100_000);
        }
    }

    private int $port = 0;

    /** @return array{body: string, location: string|null} */
    private function get(string $path): array
    {
        $curl = curl_init("http://127.0.0.1:{$this->port}{$path}");
        curl_setopt_array($curl, [CURLOPT_RETURNTRANSFER => true, CURLOPT_HEADER => true, CURLOPT_TIMEOUT => 60]);
        $response = (string) curl_exec($curl);
        $headerSize = (int) curl_getinfo($curl, CURLINFO_HEADER_SIZE);
        preg_match('/^Location: (.+)$/mi', substr($response, 0, $headerSize), $location);

        return ['body' => substr($response, $headerSize), 'location' => isset($location[1]) ? trim($location[1]) : null];
    }
}
