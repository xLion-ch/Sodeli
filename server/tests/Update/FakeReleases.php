<?php

declare(strict_types=1);

namespace Sodeli\Tests\Update;

use Sodeli\Update\Package;

/**
 * Releases of a server of the tests' own, built as CI builds them (Update\Package) and signed with a key of the tests:
 * its bootstrap.php only says which version it is, and its migrations are the server's, plus one of its own from
 * 1.0.2 on. publish() puts a release into a feed folder, install() unpacks one as an admin would.
 */
final class FakeReleases
{
    public readonly string $feed;

    public readonly string $publicKey;

    /** @var non-empty-string */
    private readonly string $secretKey;

    /** @var array<string, array{zip: string, manifest: string}> */
    private array $built = [];

    public function __construct(private readonly string $work)
    {
        $this->feed = "{$work}/feed";
        mkdir($this->feed, 0o777, true);
        $pair = sodium_crypto_sign_keypair();
        $this->secretKey = sodium_crypto_sign_secretkey($pair);
        $this->publicKey = base64_encode(sodium_crypto_sign_publickey($pair));
    }

    /** @return array{zip: string, manifest: string} */
    public function build(string $version, ?string $bootstrap = null): array
    {
        if (isset($this->built[$version])) {
            return $this->built[$version];
        }
        $server = "{$this->work}/server-{$version}";
        $real = dirname(__DIR__, 2);
        foreach (['src', 'vendor', 'bin', 'public', 'migrations'] as $folder) {
            mkdir("{$server}/{$folder}", 0o777, true);
        }
        file_put_contents("{$server}/bootstrap.php", $bootstrap ?? "<?php\n\nreturn static fn(string \$root): \\Closure => static function () use (\$root): void {\n    echo 'Sodeli {$version} in ' . \$root;\n};\n");
        file_put_contents("{$server}/src/Code.php", "<?php // {$version}\n");
        file_put_contents("{$server}/vendor/autoload.php", "<?php\n");
        file_put_contents("{$server}/bin/migrate.php", "<?php\n");
        copy("{$real}/public/index.php", "{$server}/public/index.php");
        copy("{$real}/public/.htaccess", "{$server}/public/.htaccess");
        copy("{$real}/.htaccess", "{$server}/.htaccess");
        copy("{$real}/cron.php", "{$server}/cron.php");
        copy("{$real}/config.example.php", "{$server}/config.example.php");
        file_put_contents("{$server}/composer.json", json_encode(['require' => ['php' => '^8.3', 'ext-json' => '*'], 'config' => ['platform' => ['php' => '8.3.0']]]));
        foreach (glob("{$real}/migrations/*.php") ?: [] as $migration) {
            copy($migration, "{$server}/migrations/" . basename($migration));
        }
        if (version_compare($version, '1.0.2', '>=')) {
            file_put_contents("{$server}/migrations/9001_create_update_test.php", "<?php\n\nreturn ['CREATE TABLE update_test (id INT PRIMARY KEY)'];\n");
        }
        mkdir("{$server}/ui");
        file_put_contents("{$server}/ui/index.html", "<!doctype html><title>{$version}</title>");

        return $this->built[$version] = Package::build($server, "{$server}/ui", $version, "{$this->work}/out-{$version}", "https://example.com/v{$version}");
    }

    /** Builds a release and makes it the feed's latest, signed with $key (the tests' own, unless another). */
    /** @param non-empty-string|null $secretKey */
    public function publish(string $version, ?string $secretKey = null): void
    {
        $built = $this->build($version);
        copy($built['zip'], "{$this->feed}/" . basename($built['zip']));
        $json = (string) file_get_contents($built['manifest']);
        file_put_contents("{$this->feed}/sodeli-server.json", $json);
        file_put_contents("{$this->feed}/sodeli-server.json.sig", base64_encode(sodium_crypto_sign_detached($json, $secretKey ?? $this->secretKey)));
    }

    /** Unpacks a release into $root, as an admin uploads its zip's contents by FTP. */
    public function install(string $version, string $root): void
    {
        $zip = new \ZipArchive();
        self::assertTrue($zip->open($this->build($version)['zip']) === true);
        $zip->extractTo($root);
        $zip->close();
    }

    private static function assertTrue(bool $condition): void
    {
        if (!$condition) {
            throw new \RuntimeException("Can't open the package");
        }
    }
}
