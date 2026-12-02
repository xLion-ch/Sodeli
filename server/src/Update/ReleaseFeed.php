<?php

declare(strict_types=1);

namespace Sodeli\Update;

use Sodeli\Config;

/**
 * Where releases come from: GitHub's latest release of xLion-ch/Sodeli, as plain downloads, since GitHub's API allows
 * an address only 60 requests an hour, and on a shared webspace many sites share one. Its sodeli-server.json counts only
 * once its signature (sodeli-server.json.sig) verifies with ReleaseKey.
 *
 * The tests set another feed, a folder with the same files, by config.php's update_feed or, for the installer, which
 * has no config.php yet, the environment's SODELI_UPDATE_FEED; and a key of their own by update_key. Only another
 * feed may be http: or file:.
 */
final readonly class ReleaseFeed
{
    public const string GITHUB = 'https://github.com/xLion-ch/Sodeli/releases';
    private const int MANIFEST_MAX_BYTES = 65536;

    public function __construct(
        private ?string $feed = null,
        private ?string $extraKey = null,
    ) {}

    public static function of(?Config $config): self
    {
        $environment = getenv('SODELI_UPDATE_FEED');

        $key = getenv('SODELI_UPDATE_KEY');

        return new self(
            $config !== null ? $config->updateFeed : (is_string($environment) && $environment !== '' ? $environment : null),
            $config !== null ? $config->updateKey : (is_string($key) && $key !== '' ? $key : null),
        );
    }

    /**
     * The latest release's manifest, verified, and its JSON as signed.
     *
     * @return array{Manifest, string}
     *
     * @throws UpdateError "unreachable", "signature", "manifest-invalid"
     */
    public function latest(int $timeout = 20): array
    {
        $json = $this->fetch($this->url('sodeli-server.json'), self::MANIFEST_MAX_BYTES, $timeout);
        $signature = $this->fetch($this->url('sodeli-server.json.sig'), 1024, $timeout);
        if (!ReleaseKey::verifies($json, $signature, $this->extraKey)) {
            throw new UpdateError('signature');
        }

        return [Manifest::parse($json), $json];
    }

    /** Where a release's package is: by its tag on GitHub, or beside the manifest in another feed. */
    public function packageUrl(Manifest $manifest): string
    {
        return $this->feed === null
            ? self::GITHUB . "/download/v{$manifest->version}/" . rawurlencode($manifest->package)
            : rtrim($this->feed, '/') . '/' . rawurlencode($manifest->package);
    }

    /**
     * Downloads $url into $file, carrying on from what $file holds already, until it holds $size bytes or $deadline
     * (a Unix time) comes. A server that doesn't resume sends it from the start again.
     *
     * @return bool whether $file is complete
     *
     * @throws UpdateError "unreachable", "too-large"
     */
    public function download(string $url, string $file, int $size, int $deadline): bool
    {
        clearstatcache(true, $file);
        $have = is_file($file) ? (int) filesize($file) : 0;
        if ($have === $size) {
            return true;
        }
        if ($have > $size) {
            unlink($file);
            $have = 0;
        }
        $part = $file . '.part';
        $out = fopen($part, 'wb');
        if ($out === false) {
            throw new UpdateError('unreachable', "Can't write {$part}");
        }
        $curl = $this->curl($url, max(5, $deadline - time()));
        // file: answers no status, and the tests' files are small: always whole.
        $local = str_starts_with($url, 'file:');
        if ($have > 0 && !$local) {
            curl_setopt($curl, CURLOPT_RANGE, "{$have}-");
        }
        $written = 0;
        curl_setopt($curl, CURLOPT_WRITEFUNCTION, static function ($curl, string $data) use ($out, &$written, $size): int {
            $written += strlen($data);

            return $written > $size ? 0 : (int) fwrite($out, $data);
        });
        $ok = curl_exec($curl) !== false;
        $errno = curl_errno($curl);
        $status = $local && $ok ? 200 : (int) curl_getinfo($curl, CURLINFO_RESPONSE_CODE);
        fclose($out);
        if ($written > $size) {
            @unlink($part);

            throw new UpdateError('too-large');
        }
        // A timeout keeps what came; anything else that failed counts as nothing.
        if (!$ok && $errno !== CURLE_OPERATION_TIMEDOUT || !in_array($status, [200, 206], true)) {
            @unlink($part);

            throw new UpdateError('unreachable', "{$url}: HTTP {$status}, curl {$errno}");
        }
        if ($status === 206 && $have > 0) {
            file_put_contents($file, (string) file_get_contents($part), FILE_APPEND);
            unlink($part);
        } else {
            rename($part, $file);
        }
        clearstatcache(true, $file);

        return (int) filesize($file) === $size;
    }

    /** @throws UpdateError "unreachable" */
    private function fetch(string $url, int $max, int $timeout): string
    {
        $curl = $this->curl($url, $timeout);
        $body = '';
        curl_setopt($curl, CURLOPT_WRITEFUNCTION, static function ($curl, string $data) use (&$body, $max): int {
            $body .= $data;

            return strlen($body) > $max ? 0 : strlen($data);
        });
        $ok = curl_exec($curl) !== false;
        $status = (int) curl_getinfo($curl, CURLINFO_RESPONSE_CODE);
        // file: answers no status.
        if (!$ok || !in_array($status, [0, 200], true)) {
            throw new UpdateError('unreachable', "{$url}: HTTP {$status}, curl " . curl_errno($curl));
        }

        return $body;
    }

    private function url(string $name): string
    {
        return ($this->feed === null ? self::GITHUB . '/latest/download' : rtrim($this->feed, '/')) . '/' . $name;
    }

    private function curl(string $url, int $timeout): \CurlHandle
    {
        if (!function_exists('curl_init')) {
            throw new UpdateError('unreachable', 'PHP has no curl');
        }
        $curl = curl_init($url);
        // CURLOPT_PROTOCOLS_STR only with curl 7.85 or later; hosts may have an older one.
        if (defined('CURLOPT_PROTOCOLS_STR') && defined('CURLOPT_REDIR_PROTOCOLS_STR')) {
            $protocols = $this->feed === null ? 'https' : 'https,http,file';
            curl_setopt($curl, constant('CURLOPT_PROTOCOLS_STR'), $protocols);
            curl_setopt($curl, constant('CURLOPT_REDIR_PROTOCOLS_STR'), $protocols);
        } else {
            $protocols = $this->feed === null ? CURLPROTO_HTTPS : CURLPROTO_HTTPS | CURLPROTO_HTTP | CURLPROTO_FILE;
            curl_setopt($curl, CURLOPT_PROTOCOLS, $protocols);
            curl_setopt($curl, CURLOPT_REDIR_PROTOCOLS, $protocols);
        }
        curl_setopt_array($curl, [
            CURLOPT_FOLLOWLOCATION => true,
            CURLOPT_MAXREDIRS => 5,
            CURLOPT_CONNECTTIMEOUT => min(10, $timeout),
            CURLOPT_TIMEOUT => $timeout,
            CURLOPT_FAILONERROR => false,
            CURLOPT_USERAGENT => 'Sodeli',
        ]);

        return $curl;
    }
}
