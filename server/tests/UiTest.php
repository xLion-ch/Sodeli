<?php

declare(strict_types=1);

namespace Sodeli\Tests;

final class UiTest extends AppTestCase
{
    private const string PAGE = '<!doctype html><html><head>'
        . '<script type="module" crossorigin>console.log("<\/script>")</script>'
        . '</head><body><div id="root"></div></body></html>';

    public function testServesTheBuildAtEveryPath(): void
    {
        file_put_contents($this->root . '/ui/index.html', self::PAGE);

        foreach (['/', '/some/page', '/apish'] as $path) {
            $response = $this->request('GET', $path);
            self::assertSame(200, $response->getStatusCode(), $path);
            self::assertSame(self::PAGE, (string) $response->getBody());
            self::assertSame('no-cache', $response->getHeaderLine('Cache-Control'));
        }
    }

    public function testAnswers304WhileTheBuildIsTheSame(): void
    {
        file_put_contents($this->root . '/ui/index.html', self::PAGE);
        $etag = '"' . hash('sha256', self::PAGE) . '"';
        $first = $this->request('GET', '/');
        self::assertSame($etag, $first->getHeaderLine('ETag'));
        self::assertSame('Accept-Encoding', $first->getHeaderLine('Vary'));

        // Also weak, among others, and as Apache's mod_deflate passes it on.
        foreach ([$etag, 'W/' . $etag, '"other", ' . $etag, '"' . hash('sha256', self::PAGE) . '-gzip"', '*'] as $tag) {
            $response = $this->request('GET', '/some/page', ['If-None-Match' => $tag]);
            self::assertSame(304, $response->getStatusCode(), $tag);
            self::assertSame('', (string) $response->getBody(), $tag);
            self::assertSame($etag, $response->getHeaderLine('ETag'), $tag);
            self::assertSame('no-cache', $response->getHeaderLine('Cache-Control'), $tag);
            // The browser keeps a 304's headers: the page's own policy, not the middleware's, which blocks everything.
            self::assertSame($first->getHeaderLine('Content-Security-Policy'), $response->getHeaderLine('Content-Security-Policy'), $tag);
        }

        file_put_contents($this->root . '/ui/index.html', self::PAGE . ' ');
        $updated = $this->request('GET', '/', ['If-None-Match' => $etag]);
        self::assertSame(200, $updated->getStatusCode());
        self::assertSame(self::PAGE . ' ', (string) $updated->getBody());
    }

    public function testGzipsForBrowsersThatTakeIt(): void
    {
        file_put_contents($this->root . '/ui/index.html', self::PAGE);

        $response = $this->request('GET', '/', ['Accept-Encoding' => 'br, gzip, deflate']);
        self::assertSame('gzip', $response->getHeaderLine('Content-Encoding'));
        self::assertSame(self::PAGE, gzdecode((string) $response->getBody()));
        self::assertFileExists($this->root . '/var/ui-cache/' . hash('sha256', self::PAGE) . '.html.gz');
        // From the copy, the second time.
        $again = $this->request('GET', '/', ['Accept-Encoding' => 'gzip']);
        self::assertSame(self::PAGE, gzdecode((string) $again->getBody()));

        foreach (['', 'br', 'gzip;q=0', 'identity'] as $accept) {
            $plain = $this->request('GET', '/', ['Accept-Encoding' => $accept]);
            self::assertSame('', $plain->getHeaderLine('Content-Encoding'), $accept);
            self::assertSame(self::PAGE, (string) $plain->getBody(), $accept);
        }

        // A new build's copy replaces the old one.
        file_put_contents($this->root . '/ui/index.html', self::PAGE . ' ');
        $this->request('GET', '/', ['Accept-Encoding' => 'gzip']);
        self::assertSame(
            [hash('sha256', self::PAGE . ' ') . '.html.gz'],
            array_values(array_diff(scandir($this->root . '/var/ui-cache') ?: [], ['.', '..'])),
        );
    }

    public function testAllowsOnlyTheInlineScriptByItsHash(): void
    {
        file_put_contents($this->root . '/ui/index.html', self::PAGE);
        $hash = base64_encode(hash('sha256', 'console.log("<\/script>")', true));

        $policy = $this->request('GET', '/')->getHeaderLine('Content-Security-Policy');

        self::assertStringContainsString("script-src 'sha256-{$hash}';", $policy);
        self::assertStringNotContainsString('unsafe-eval', $policy);
        // Files in pages, which the app shows from blob: URLs.
        self::assertStringContainsString("img-src 'self' data: blob:;", $policy);
        self::assertStringContainsString("media-src 'self' blob:;", $policy);
    }

    public function testHashesAScriptOfMegabytes(): void
    {
        $script = 'console.log("' . str_repeat('x', 3_000_000) . '")';
        file_put_contents($this->root . '/ui/index.html', '<!doctype html><script type="module">' . $script . '</script>');
        $hash = base64_encode(hash('sha256', $script, true));

        $policy = $this->request('GET', '/')->getHeaderLine('Content-Security-Policy');

        self::assertStringContainsString("script-src 'sha256-{$hash}';", $policy);
    }

    public function testServesTheServiceWorkerAtTheRoot(): void
    {
        file_put_contents($this->root . '/ui/index.html', self::PAGE);
        file_put_contents($this->root . '/ui/sw.js', 'self.addEventListener("fetch", () => {});');

        $response = $this->request('GET', '/sw.js');

        self::assertSame(200, $response->getStatusCode());
        self::assertSame('self.addEventListener("fetch", () => {});', (string) $response->getBody());
        self::assertSame('text/javascript; charset=utf-8', $response->getHeaderLine('Content-Type'));
        self::assertSame('no-cache', $response->getHeaderLine('Cache-Control'));
        self::assertStringContainsString("worker-src 'self'", $this->request('GET', '/')->getHeaderLine('Content-Security-Policy'));
    }

    public function testSays404WithoutAServiceWorker(): void
    {
        file_put_contents($this->root . '/ui/index.html', self::PAGE);

        self::assertSame(404, $this->request('GET', '/sw.js')->getStatusCode());
    }

    public function testServesTheWebAppsManifestAndIcons(): void
    {
        file_put_contents($this->root . '/ui/index.html', self::PAGE);
        file_put_contents($this->root . '/ui/manifest.webmanifest', '{"name":"Sodeli"}');
        mkdir($this->root . '/ui/app-icons');
        file_put_contents($this->root . '/ui/app-icons/apple-touch-icon.png', 'png');

        $manifest = $this->request('GET', '/manifest.webmanifest');
        self::assertSame(200, $manifest->getStatusCode());
        self::assertSame('{"name":"Sodeli"}', (string) $manifest->getBody());
        self::assertSame('application/manifest+json', $manifest->getHeaderLine('Content-Type'));
        self::assertSame('no-cache', $manifest->getHeaderLine('Cache-Control'));

        $icon = $this->request('GET', '/app-icons/apple-touch-icon.png');
        self::assertSame(200, $icon->getStatusCode());
        self::assertSame('png', (string) $icon->getBody());
        self::assertSame('image/png', $icon->getHeaderLine('Content-Type'));
    }

    public function testServesOnlyTheListedFilesBesideTheBuild(): void
    {
        file_put_contents($this->root . '/ui/index.html', self::PAGE);
        mkdir($this->root . '/ui/app-icons');
        file_put_contents($this->root . '/ui/app-icons/other.png', 'png');

        // Listed, but not there.
        self::assertSame(404, $this->request('GET', '/app-icons/icon-512.png')->getStatusCode());
        self::assertSame(404, $this->request('GET', '/manifest.webmanifest')->getStatusCode());
        // There, but not listed.
        self::assertSame(404, $this->request('GET', '/app-icons/other.png')->getStatusCode());
        // Out of ui/: the app, as at every other path.
        file_put_contents($this->root . '/secret.txt', 'secret');
        foreach (['/app-icons/..%2F..%2Fsecret.txt', '/app-icons/../../secret.txt'] as $path) {
            self::assertSame(self::PAGE, (string) $this->request('GET', $path)->getBody(), $path);
        }
    }

    public function testSays503WithoutABuild(): void
    {
        self::assertSame(503, $this->request('GET', '/')->getStatusCode());
    }
}
