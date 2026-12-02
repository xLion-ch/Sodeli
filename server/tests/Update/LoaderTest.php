<?php

declare(strict_types=1);

namespace Sodeli\Tests\Update;

use PHPUnit\Framework\TestCase;

/** public/index.php, the loader: which version it runs, and how it goes back from one that doesn't start. */
final class LoaderTest extends TestCase
{
    private string $work;

    private string $installation;

    private FakeReleases $releases;

    protected function setUp(): void
    {
        $this->work = sys_get_temp_dir() . '/sodeli-loader-' . bin2hex(random_bytes(6));
        mkdir($this->work . '/installation', 0o777, true);
        $this->installation = (string) realpath($this->work . '/installation');
        $this->releases = new FakeReleases($this->work);
        $this->releases->install('1.0.1', $this->installation);
        mkdir($this->installation . '/var/update', 0o777, true);
    }

    protected function tearDown(): void
    {
        exec('rm -rf ' . escapeshellarg($this->work));
    }

    public function testRunsTheNewestVersionOfAFreshInstallation(): void
    {
        $this->add('1.0.2');

        self::assertSame("Sodeli 1.0.2 in {$this->installation}", $this->load());
    }

    public function testRunsTheVersionVarCurrentNames(): void
    {
        $this->add('1.0.2');
        file_put_contents($this->installation . '/var/current', "1.0.1\n");

        self::assertSame("Sodeli 1.0.1 in {$this->installation}", $this->load());
    }

    public function testGoesBackForGoodFromAVersionThatDoesntStart(): void
    {
        $this->add('1.0.2', "<?php\n\nreturn static fn( => 'broken';\n");
        file_put_contents($this->installation . '/var/current', "1.0.2\n");
        file_put_contents($this->installation . '/var/previous', "1.0.1\n");

        // The browser is sent to ask again.
        self::assertSame('', $this->load());
        self::assertSame("1.0.1\n", file_get_contents($this->installation . '/var/current'));
        self::assertSame("1.0.2\n", file_get_contents($this->installation . '/var/previous'));
        self::assertSame("Sodeli 1.0.1 in {$this->installation}", $this->load());
        $log = json_decode((string) file_get_contents($this->installation . '/var/update/log.jsonl'), true);
        self::assertIsArray($log);
        self::assertSame(['fell-back', '1.0.2', '1.0.1'], [$log['event'], $log['version'], $log['detail']]);
    }

    public function testSaysSoWhenNoVersionStarts(): void
    {
        file_put_contents($this->installation . '/versions/1.0.1/bootstrap.php', "<?php\n\nthrow new \\Error('broken');\n");

        self::assertSame("Sodeli doesn't start. The web server's error log has the details.\n", $this->load());
    }

    private function add(string $version, ?string $bootstrap = null): void
    {
        $folder = $this->work . "/add-{$version}";
        mkdir($folder);
        $zip = new \ZipArchive();
        self::assertTrue($zip->open($this->releases->build($version)['zip']) === true);
        $zip->extractTo($folder);
        $zip->close();
        rename("{$folder}/versions/{$version}", $this->installation . "/versions/{$version}");
        if ($bootstrap !== null) {
            file_put_contents($this->installation . "/versions/{$version}/bootstrap.php", $bootstrap);
        }
    }

    private function load(): string
    {
        $process = proc_open([PHP_BINARY, '-d', 'log_errors=0', '-d', 'display_errors=0', $this->installation . '/public/index.php'], [1 => ['pipe', 'w'], 2 => ['pipe', 'w']], $pipes, null, ['REQUEST_METHOD' => 'GET', 'REQUEST_URI' => '/']);
        self::assertIsResource($process);
        $output = (string) stream_get_contents($pipes[1]);
        proc_close($process);

        return $output;
    }
}
