<?php

declare(strict_types=1);

namespace Sodeli\Tests\Update;

use Sodeli\Paths;
use Sodeli\Tests\DatabaseTestCase;
use Sodeli\Update\ReleaseFeed;
use Sodeli\Update\UpdateError;
use Sodeli\Update\UpdateLog;
use Sodeli\Update\Updater;

/** An installation of 1.0.1 that updates itself to 1.0.2, from a feed of the tests' own. */
final class UpdaterTest extends DatabaseTestCase
{
    private FakeReleases $releases;

    private string $installation;

    protected function setUp(): void
    {
        parent::setUp();
        mkdir($this->root . '/installation');
        $this->installation = (string) realpath($this->root . '/installation');
        $this->releases = new FakeReleases($this->root . '/releases');
        $this->releases->install('1.0.1', $this->installation);
        mkdir($this->installation . '/var/files', 0o777, true);
    }

    public function testInstallsTheLatestReleaseStepByStep(): void
    {
        $this->releases->publish('1.0.2');
        // As on a server installed before releases brought cron.php.
        unlink($this->installation . '/cron.php');
        $updater = $this->updater();
        self::assertSame('1.0.1', $updater->running());
        self::assertNull($updater->obstacle());

        self::assertSame('1.0.2', $updater->check()?->version);
        $updater->start();
        $this->finish($updater);

        self::assertNull($updater->state());
        self::assertSame("1.0.2\n", file_get_contents($this->installation . '/var/current'));
        self::assertSame("1.0.1\n", file_get_contents($this->installation . '/var/previous'));
        self::assertSame(['1.0.1', '1.0.2'], self::folders($this->installation . '/versions'));
        self::assertContains('update_test', $this->column('SHOW TABLES'));
        self::assertSame([], glob($this->installation . '/var/update/download/*') ?: []);
        self::assertSame(['installed', 'migrated', 'started', 'available'], array_column((new UpdateLog($this->installed('1.0.1')))->recent(), 'event'));
        // The update brought cron.php, and kept no copy of it or the loader.
        self::assertFileEquals(dirname(__DIR__, 2) . '/cron.php', $this->installation . '/cron.php');
        self::assertFileDoesNotExist($this->installation . '/var/update/cron.php');
        self::assertFileDoesNotExist($this->installation . '/var/update/index.php');
        // The loader serves the new version.
        self::assertSame("Sodeli 1.0.2 in {$this->installation}", $this->load());
        // Running 1.0.2, it's up to date.
        self::assertNull($this->updater('1.0.2')->check());
    }

    public function testRefusesAReleaseSignedWithAnotherKey(): void
    {
        $this->releases->publish('1.0.2', sodium_crypto_sign_secretkey(sodium_crypto_sign_keypair()));

        try {
            $this->updater()->check();
            self::fail('No error');
        } catch (UpdateError $error) {
            self::assertSame('signature', $error->error);
        }
        self::assertNull($this->updater()->available());
        self::assertSame(['at' => $this->updater()->lastCheck()['at'], 'error' => 'signature'], $this->updater()->lastCheck());
    }

    public function testStopsAtAPackageThatIsntTheOneSigned(): void
    {
        $this->releases->publish('1.0.2');
        $updater = $this->updater();
        $updater->check();
        // As large as the one signed, but one byte changed.
        $package = fopen($this->releases->feed . '/sodeli-server-1.0.2.zip', 'r+');
        self::assertIsResource($package);
        fseek($package, 100);
        $byte = (string) fread($package, 1);
        fseek($package, 100);
        fwrite($package, chr(ord($byte) ^ 1));
        fclose($package);

        $updater->start();
        $this->finish($updater);

        self::assertSame(['step' => 'failed', 'version' => '1.0.2', 'error' => 'checksum'], array_intersect_key((array) $updater->state(), ['step' => 1, 'version' => 1, 'error' => 1]));
        self::assertFileDoesNotExist($this->installation . '/var/current');
        self::assertSame(['1.0.1'], self::folders($this->installation . '/versions'));
        self::assertSame("Sodeli 1.0.1 in {$this->installation}", $this->load());
    }

    public function testGoesBackToThePreviousVersion(): void
    {
        $this->releases->publish('1.0.2');
        $updater = $this->updater();
        $updater->check();
        $updater->start();
        $this->finish($updater);

        $this->updater('1.0.2')->rollback();

        self::assertSame("1.0.1\n", file_get_contents($this->installation . '/var/current'));
        self::assertSame("1.0.2\n", file_get_contents($this->installation . '/var/previous'));
        self::assertSame("Sodeli 1.0.1 in {$this->installation}", $this->load());
    }

    public function testSwitchesToAVersionUploadedByFtp(): void
    {
        $uploaded = $this->root . '/uploaded';
        $this->releases->install('1.0.2', $uploaded);
        rename("{$uploaded}/versions/1.0.2", $this->installation . '/versions/1.0.2');
        $updater = $this->updater();
        self::assertSame('1.0.2', $updater->uploadedFolder());

        $updater->startFolder('1.0.2');
        $this->finish($updater);

        self::assertSame("1.0.2\n", file_get_contents($this->installation . '/var/current'));
        self::assertContains('update_test', $this->column('SHOW TABLES'));
    }

    public function testRefusesAnUploadedVersionWhoseFilesChanged(): void
    {
        $uploaded = $this->root . '/uploaded';
        $this->releases->install('1.0.2', $uploaded);
        rename("{$uploaded}/versions/1.0.2", $this->installation . '/versions/1.0.2');
        file_put_contents($this->installation . '/versions/1.0.2/src/Code.php', '<?php // changed');
        $updater = $this->updater();

        $updater->startFolder('1.0.2');
        $this->finish($updater);

        self::assertSame('files', $updater->state()['error'] ?? null);
        self::assertFileDoesNotExist($this->installation . '/var/current');
        self::assertNotContains('update_test', $this->column('SHOW TABLES'));
    }

    public function testDoesNothingInARepository(): void
    {
        $updater = new Updater(new Paths($this->root), new ReleaseFeed('file://' . $this->releases->feed, $this->releases->publicKey), new UpdateLog(new Paths($this->root)), $this->pdo);

        self::assertSame('dev', $updater->running());
        self::assertSame('dev', $updater->obstacle());
        $this->expectExceptionObject(new UpdateError('dev'));
        $updater->start();
    }

    private function installed(string $version = '1.0.1'): Paths
    {
        return new Paths($this->installation, $this->installation . "/versions/{$version}");
    }

    private function updater(string $version = '1.0.1'): Updater
    {
        $paths = $this->installed($version);

        return new Updater($paths, new ReleaseFeed('file://' . $this->releases->feed, $this->releases->publicKey), new UpdateLog($paths), $this->pdo);
    }

    private function finish(Updater $updater): void
    {
        for ($i = 0; $i < 20 && !$updater->step(time() + 20); $i++) {
            // Each step carries on where the last stopped.
        }
    }

    /** What public/index.php, the loader, answers. */
    private function load(): string
    {
        $process = proc_open([PHP_BINARY, $this->installation . '/public/index.php'], [1 => ['pipe', 'w'], 2 => ['pipe', 'w']], $pipes, null, ['REQUEST_METHOD' => 'GET', 'REQUEST_URI' => '/']);
        self::assertIsResource($process);
        $output = (string) stream_get_contents($pipes[1]);
        proc_close($process);

        return $output;
    }

    /** @return list<string> */
    private static function folders(string $path): array
    {
        $folders = array_map(basename(...), glob("{$path}/*", GLOB_ONLYDIR) ?: []);
        sort($folders);

        return $folders;
    }
}
