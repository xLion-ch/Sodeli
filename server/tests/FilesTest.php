<?php

declare(strict_types=1);

namespace Sodeli\Tests;

use Psr\Http\Message\ResponseInterface;
use Sodeli\Config;
use Sodeli\DatabaseConfig;
use Sodeli\FilesConfig;

final class FilesTest extends DatabaseTestCase
{
    private string $token;

    private string $space;

    private FilesConfig $files;

    protected function setUp(): void
    {
        $this->files = new FilesConfig();
        parent::setUp();
        $this->token = $this->setUpAdmin();
        $spaces = self::json($this->request('GET', '/api/spaces', $this->auth()))['spaces'];
        self::assertIsArray($spaces);
        self::assertIsArray($spaces[0]);
        self::assertIsString($spaces[0]['id']);
        $this->space = $spaces[0]['id'];
    }

    public function testStoresAFileOnceAndServesItAsAnAttachment(): void
    {
        $id = self::id('photo');
        $put = $this->upload($id, "\x89PNG contents", 'image/png; charset=binary', rawurlencode('Grüezi "1".png'));
        self::assertSame(200, $put->getStatusCode(), (string) $put->getBody());
        self::assertTrue(self::json($put)['stored']);
        // Sent again, with other contents: the first stays.
        self::assertFalse(self::json($this->upload($id, 'other', 'text/html', 'x.html'))['stored']);

        $get = $this->request('GET', "/api/spaces/{$this->space}/files/{$id}", $this->auth());
        self::assertSame(200, $get->getStatusCode());
        self::assertSame("\x89PNG contents", (string) $get->getBody());
        self::assertSame('application/octet-stream', $get->getHeaderLine('Content-Type'));
        self::assertSame('image/png', $get->getHeaderLine('X-File-Type'));
        self::assertSame('Gr%C3%BCezi%20%221%22.png', $get->getHeaderLine('X-File-Name'));
        self::assertSame('13', $get->getHeaderLine('Content-Length'));
        self::assertSame(
            "attachment; filename=\"Gr__ezi _1_.png\"; filename*=UTF-8''Gr%C3%BCezi%20%221%22.png",
            $get->getHeaderLine('Content-Disposition'),
        );
        self::assertStringContainsString('sandbox', $get->getHeaderLine('Content-Security-Policy'));
        self::assertFileExists("{$this->root}/var/files/{$this->space}/{$id}");
        $rows = $this->pdo->prepare('SELECT name, type, size, device_name FROM files');
        $rows->execute();
        self::assertSame([['Grüezi "1".png', 'image/png', 13, 'Test']], $rows->fetchAll(\PDO::FETCH_NUM));
    }

    public function testNamesAndTypesThatArentValidBecomeDefaults(): void
    {
        $this->upload(self::id('a'), 'a', 'not a type', '');
        $this->upload(self::id('b'), 'b', 'text/plain', rawurlencode("line\nbreak"));

        self::assertSame(['file', 'file'], $this->column('SELECT name FROM files ORDER BY id'));
        self::assertSame(['application/octet-stream', 'text/plain'], $this->column('SELECT type FROM files ORDER BY id'));
    }

    public function testRefusesAFileLargerThanConfigPhpAllows(): void
    {
        $this->files = new FilesConfig(maxFileBytes: 5, maxAccountBytes: null, maxServerBytes: null);

        // By its Content-Length, before its contents, or as they come.
        $said = $this->upload(self::id('big'), 'x', 'text/plain', 'big.txt', ['Content-Length' => '6']);
        $sent = $this->upload(self::id('big'), 'sixsix', 'text/plain', 'big.txt');
        $fits = $this->upload(self::id('small'), 'five5', 'text/plain', 'small.txt');

        self::assertSame([413, 'too-large'], [$said->getStatusCode(), self::json($said)['error']]);
        self::assertSame([413, 'too-large'], [$sent->getStatusCode(), self::json($sent)['error']]);
        self::assertSame(200, $fits->getStatusCode());
        self::assertSame([self::id('small')], $this->column('SELECT id FROM files'));
        self::assertSame([self::id('small')], array_values(array_diff(scandir("{$this->root}/var/files/{$this->space}") ?: [], ['.', '..'])));
    }

    public function testRefusesAFileThatDoesntFitInTheAccountsOrTheServersTotal(): void
    {
        $this->files = new FilesConfig(maxFileBytes: null, maxAccountBytes: 10, maxServerBytes: 100);
        self::assertSame(200, $this->upload(self::id('a'), 'eight888', 'text/plain', 'a.txt')->getStatusCode());
        self::assertSame(['files' => ['blocks' => FilesConfig::BLOCKS, 'maxFileBytes' => null, 'room' => 2], 'reminders' => null, 'mail' => false, 'update' => null], self::json($this->request('GET', '/api/config', $this->auth())));

        $account = $this->upload(self::id('b'), 'three', 'text/plain', 'b.txt');
        self::assertSame(413, $account->getStatusCode());
        self::assertSame(['no-room', 'account'], [self::json($account)['error'], self::json($account)['field']]);
        // Sent again: still refused, and nothing kept.
        self::assertSame(413, $this->upload(self::id('b'), 'three', 'text/plain', 'b.txt', ['Content-Length' => '5'])->getStatusCode());

        $this->files = new FilesConfig(maxFileBytes: null, maxAccountBytes: 100, maxServerBytes: 9);
        $server = $this->upload(self::id('b'), 'xx', 'text/plain', 'b.txt');
        self::assertSame(['no-room', 'server'], [self::json($server)['error'], self::json($server)['field']]);
        self::assertSame(['files' => ['blocks' => FilesConfig::BLOCKS, 'maxFileBytes' => null, 'room' => 1], 'reminders' => null, 'mail' => false, 'update' => null], self::json($this->request('GET', '/api/config', $this->auth())));

        // A file the server has already takes no more room.
        self::assertFalse(self::json($this->upload(self::id('a'), 'eight888', 'text/plain', 'a.txt'))['stored']);
        self::assertSame([1], $this->column('SELECT COUNT(*) FROM files'));
    }

    public function testKeepsOthersOutAndRefusesReaders(): void
    {
        $theirs = str_repeat('t', 22);
        $this->pdo->exec("INSERT INTO spaces (id, created_at) VALUES ('{$theirs}', UTC_TIMESTAMP())");
        $id = self::id('f');

        self::assertSame(404, $this->upload($id, 'x', 'text/plain', 'x.txt', [], $theirs)->getStatusCode());
        self::assertSame(404, $this->request('GET', "/api/spaces/{$theirs}/files/{$id}", $this->auth())->getStatusCode());
        self::assertSame(401, $this->request('GET', "/api/spaces/{$this->space}/files/{$id}")->getStatusCode());

        $this->pdo->exec("INSERT INTO space_members (space_id, user_id, role, created_at) VALUES ('{$theirs}', 1, 'reader', UTC_TIMESTAMP())");
        self::assertSame(403, $this->upload($id, 'x', 'text/plain', 'x.txt', [], $theirs)->getStatusCode());

        self::assertSame(404, $this->request('GET', "/api/spaces/{$this->space}/files/{$id}", $this->auth())->getStatusCode());
        self::assertSame(404, $this->request('GET', "/api/spaces/{$this->space}/files/..%2Fx", $this->auth())->getStatusCode());
        self::assertSame([0], $this->column('SELECT COUNT(*) FROM files'));
    }

    public function testTellsTheAppWhichFileBlocksTheEditorOffers(): void
    {
        $config = self::json($this->request('GET', '/api/config', $this->auth()));
        self::assertSame(['files' => ['blocks' => ['image', 'video', 'audio', 'file'], 'maxFileBytes' => 50 * FilesConfig::MB, 'room' => 2048 * FilesConfig::MB], 'reminders' => null, 'mail' => false, 'update' => null], $config);
        self::assertSame(401, $this->request('GET', '/api/config')->getStatusCode());
    }

    protected function config(): Config
    {
        return new Config(false, new DatabaseConfig('127.0.0.1', 1, 'none', 'none', 'none'), files: $this->files);
    }

    /** @return array<string, string> */
    private function auth(): array
    {
        return ['Authorization' => "Bearer {$this->token}"];
    }

    /** @param array<string, string> $headers */
    private function upload(string $id, string $contents, string $type, string $name, array $headers = [], ?string $space = null): ResponseInterface
    {
        $space ??= $this->space;

        return $this->request('PUT', "/api/spaces/{$space}/files/{$id}", [
            ...$this->auth(),
            'Content-Type' => $type,
            'X-File-Name' => $name,
            ...$headers,
        ], body: $contents);
    }

    private static function id(string $name): string
    {
        return str_pad($name, 22, 'x');
    }
}
