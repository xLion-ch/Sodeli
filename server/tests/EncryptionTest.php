<?php

declare(strict_types=1);

namespace Sodeli\Tests;

use Psr\Http\Message\ResponseInterface;
use Sodeli\Sync\Encryption;
use Sodeli\Sync\FileTrash;

/** An account's encryption, as the server keeps and enforces it. */
final class EncryptionTest extends DatabaseTestCase
{
    private const string SALT = 'AAECAwQFBgcICQoLDA0ODw';

    private string $token;

    private string $space;

    protected function setUp(): void
    {
        parent::setUp();
        $this->token = $this->setUpAdmin();
        $spaces = self::json($this->request('GET', '/api/spaces', $this->auth()))['spaces'];
        self::assertIsArray($spaces);
        self::assertIsArray($spaces[0]);
        self::assertIsString($spaces[0]['id']);
        $this->space = $spaces[0]['id'];
    }

    public function testNamesTheSamePlaintextFieldsAsTheApp(): void
    {
        $fixtures = json_decode((string) file_get_contents(__DIR__ . '/fixtures/plaintext-fields.json'), true, flags: JSON_THROW_ON_ERROR);
        self::assertIsArray($fixtures);
        self::assertSame($fixtures['plain'], Encryption::PLAIN);
        self::assertIsArray($fixtures['cases']);
        foreach ($fixtures['cases'] as $case) {
            self::assertIsArray($case);
            self::assertIsString($case['type']);
            self::assertIsArray($case['set']);
            $sealed = array_values(array_filter(array_keys($case['set']), static fn(int|string $field): bool => Encryption::isSealedField($case['type'], (string) $field)));
            self::assertSame($case['sealed'], $sealed, $case['type']);
        }
    }

    public function testGoesOnAndOffInSteps(): void
    {
        self::assertSame(['state' => 'off', 'salt' => null, 'check' => null], self::json($this->request('GET', '/api/encryption', $this->auth())));
        self::assertSame(409, $this->post('finish')->getStatusCode());
        self::assertSame(409, $this->post('disable')->getStatusCode());
        self::assertSame(422, $this->post('start', ['salt' => 'short', 'check' => self::check()])->getStatusCode());
        self::assertSame(422, $this->post('start', ['salt' => self::SALT, 'check' => 'plain text'])->getStatusCode());

        self::assertSame(['state' => 'enabling', 'salt' => self::SALT, 'check' => self::check()], self::json($this->start()));
        self::assertSame(409, $this->start()->getStatusCode());
        // The account's own spaces are encrypted at once; the app hears of it with its spaces, and with the user.
        self::assertSame([true], array_column($this->spaces(), 'encrypted'));
        $me = self::json($this->request('GET', '/api/auth/me', $this->auth()))['user'];
        self::assertIsArray($me);
        self::assertIsArray($me['encryption']);
        self::assertSame('enabling', $me['encryption']['state']);

        self::assertSame('on', self::json($this->post('finish'))['state']);
        self::assertSame('disabling', self::json($this->post('disable'))['state']);
        // Not off while a space is still encrypted: the device unmarks each once it rewrote it.
        self::assertSame(409, $this->post('finish')->getStatusCode());
        self::assertSame(['encrypted' => false], self::json($this->mark($this->space, false)));
        self::assertSame(['state' => 'off', 'salt' => null, 'check' => null], self::json($this->post('finish')));
        self::assertSame(409, $this->mark($this->space, true)->getStatusCode());
    }

    public function testEncryptsASpaceMadeOfflineWhileItsOn(): void
    {
        $this->start();
        $space = str_repeat('n', 22);
        self::assertSame(409, $this->push($space, [self::change('c1', $space, 1, ['name' => 'Plain'], 'space')])->getStatusCode());
        self::assertSame(200, $this->push($space, [self::change('c2', $space, 2, ['name' => self::sealed()], 'space')])->getStatusCode());
        self::assertContains(['id' => $space, 'role' => 'owner', 'personal' => false, 'encrypted' => true], $this->spaces());
    }

    public function testRefusesPlaintextButUnderPlainPages(): void
    {
        // Before: plaintext, as ever.
        self::assertSame(200, $this->push($this->space, [self::change('c0', 'old', 0, ['title' => 'Before', 'parent' => null], 'page')])->getStatusCode());
        $this->start();

        $refused = $this->push($this->space, [self::change('c1', 'p1', 1, ['title' => 'Secret', 'parent' => null], 'page')]);
        self::assertSame(409, $refused->getStatusCode());
        self::assertSame('key-required', self::json($refused)['error']);
        // The fields the server reads stay plain; the rest is sealed.
        self::assertSame(200, $this->push($this->space, [
            self::change('c2', 'p1', 2, ['title' => self::sealed(), 'parent' => null, 'position' => 'V', 'deleted' => false, 'files' => []], 'page'),
            self::change('c3', 'b1', 3, ['page' => 'p1', 'kind' => self::sealed(), 'content' => self::sealed(), 'task' => true, 'checked' => false]),
            self::change('c4', 'old', 4, ['parent' => 'p1'], 'page'),
        ])->getStatusCode());
        self::assertSame('key-required', self::json($this->push($this->space, [self::change('c5', 'b1', 5, ['content' => []])]))['error']);
        // The account's settings stay plain.
        self::assertSame(200, $this->push($this->space, [self::change('c6', 'settings', 6, ['language' => 'de'], 'settings')])->getStatusCode());

        // A plain page takes plaintext, and its blocks, and its databases' properties and calendars, in the same push too.
        self::assertSame(200, $this->push($this->space, [
            self::change('c7', 'shared', 7, ['title' => 'Shared', 'parent' => 'p1', 'plain' => true, 'kind' => 'database'], 'page'),
            self::change('c8', 'b2', 8, ['page' => 'shared', 'kind' => 'paragraph', 'content' => []]),
            self::change('c9', 'prop', 9, ['database' => 'shared', 'name' => 'When', 'type' => 'date'], 'property'),
            self::change('ca', 'cal', 10, ['database' => 'shared', 'name' => 'Calendar'], 'calendar'),
        ])->getStatusCode());
        self::assertSame('key-required', self::json($this->push($this->space, [self::change('cb', 'b3', 11, ['page' => 'p1', 'kind' => 'paragraph'])]))['error']);
        // A calendar of a database that isn't plain: calendar apps couldn't read it.
        $calendar = $this->push($this->space, [self::change('cc', 'cal2', 12, ['database' => 'p1', 'name' => self::sealed()], 'calendar')]);
        self::assertSame(409, $calendar->getStatusCode());
        self::assertSame('encrypted', self::json($calendar)['error']);
    }

    public function testRefusesLinksAndInvitationsToEncryptedContent(): void
    {
        $this->start();
        $this->push($this->space, [
            self::change('c1', 'p1', 1, ['title' => self::sealed(), 'parent' => null], 'page'),
            self::change('c2', 'p2', 2, ['title' => 'Shared', 'parent' => null, 'plain' => true], 'page'),
        ]);
        self::assertSame('encrypted', self::json($this->request('POST', "/api/spaces/{$this->space}/links", $this->auth(), ['page' => 'p1']))['error']);
        self::assertSame(201, $this->request('POST', "/api/spaces/{$this->space}/links", $this->auth(), ['page' => 'p2'])->getStatusCode());

        $space = str_repeat('s', 22);
        $this->push($space, [self::change('c3', $space, 3, ['name' => self::sealed()], 'space')]);
        $grace = $this->setUpUser($this->token, 'grace@example.com', 'Grace');
        $invite = $this->request('POST', "/api/spaces/{$space}/members", $this->auth(), ['user' => $grace['id'], 'role' => 'editor']);
        self::assertSame(409, $invite->getStatusCode());
        self::assertSame('encrypted', self::json($invite)['error']);

        // Its owner's device rewrites it in plaintext, unmarks it, and then shares it.
        self::assertSame(200, $this->mark($space, false)->getStatusCode());
        self::assertSame(204, $this->request('POST', "/api/spaces/{$space}/members", $this->auth(), ['user' => $grace['id'], 'role' => 'editor'])->getStatusCode());
        // Shared, it's no one's alone, and can't be marked again.
        self::assertSame(409, $this->mark($space, true)->getStatusCode());
        self::assertSame(403, $this->request('PUT', "/api/spaces/{$space}/encryption", ['Authorization' => "Bearer {$grace['token']}"], ['encrypted' => false])->getStatusCode());
    }

    public function testCompactsASpaceSoThatOlderDevicesStartOver(): void
    {
        $this->push($this->space, [self::change('c1', 'p1', 1, ['title' => 'Plaintext', 'parent' => null], 'page')]);
        $before = self::json($this->request('GET', "/api/spaces/{$this->space}/changes?after=0", $this->auth()))['cursor'];
        self::assertIsInt($before);
        self::assertSame(409, $this->request('POST', "/api/spaces/{$this->space}/compact", $this->auth())->getStatusCode());
        $this->start();
        $this->push($this->space, [self::change('c2', 'p1', 2, ['title' => self::sealed()], 'page')]);

        $compacted = self::json($this->request('POST', "/api/spaces/{$this->space}/compact", $this->auth()))['cursor'];
        self::assertIsInt($compacted);
        self::assertSame([0], $this->column('SELECT COUNT(*) FROM changes'));
        // The records stay, sealed; nothing of the plaintext is left.
        self::assertSame([1], $this->column("SELECT COUNT(*) FROM records WHERE fields LIKE '%enc1:%'"));
        self::assertSame([0], $this->column("SELECT COUNT(*) FROM changes WHERE fields LIKE '%Plaintext%'"));

        self::assertSame(['changes' => [], 'cursor' => $before, 'more' => false, 'reset' => true], array_diff_key(
            self::json($this->request('GET', "/api/spaces/{$this->space}/changes?after={$before}", $this->auth())),
            ['now' => true],
        ));
        // A device starting over starts from the records, and pulls on from where the changes went.
        $records = self::json($this->request('GET', "/api/spaces/{$this->space}/records", $this->auth()));
        self::assertSame($compacted, $records['cursor']);
        $after = self::json($this->request('GET', "/api/spaces/{$this->space}/changes?after={$compacted}", $this->auth()));
        self::assertSame([], $after['changes']);
        self::assertArrayNotHasKey('reset', $after);
    }

    public function testReplacesVersionsAndFilesOnlyForTheOwnerWhileRewriting(): void
    {
        $versions = fn(bool $replace, string $snapshot): ResponseInterface => $this->request('POST', "/api/spaces/{$this->space}/versions", $this->auth(), [
            'versions' => [['id' => str_pad('v1', 22, 'x'), 'page' => 'p1', 'madeAt' => 1_000, 'snapshot' => json_decode($snapshot)]],
            'replace' => $replace,
        ]);
        $file = str_pad('f1', 22, 'x');
        $upload = fn(string $contents, string $name, string $replace = '', string $type = 'text/plain'): ResponseInterface => $this->request('PUT', "/api/spaces/{$this->space}/files/{$file}", [
            ...$this->auth(),
            'Content-Type' => $type,
            'X-File-Name' => $name,
            'X-Replace' => $replace,
        ], body: $contents);

        self::assertSame(1, self::json($versions(false, '{"title":"Plain","blocks":[]}'))['stored']);
        self::assertTrue(self::json($upload('plain contents', 'notes.txt'))['stored']);
        self::assertSame(409, $versions(true, '{"enc":"enc1:AAAA","files":[]}')->getStatusCode());
        self::assertSame(409, $upload('sealed', 'enc1:BBBB', '1')->getStatusCode());

        $this->start();
        self::assertSame(1, self::json($versions(true, '{"enc":"enc1:AAAA","files":[]}'))['stored']);
        self::assertSame(['{"enc":"enc1:AAAA","files":[]}'], $this->column('SELECT snapshot FROM versions'));
        self::assertTrue(self::json($upload('sealed contents', 'enc1:BBBB', '1', 'application/octet-stream'))['stored']);
        self::assertSame(['enc1:BBBB'], $this->column('SELECT name FROM files'));
        self::assertSame([15], $this->column('SELECT size FROM files'));

        $listed = self::json($this->request('GET', "/api/spaces/{$this->space}/files", $this->auth()));
        self::assertSame(['files' => [['id' => $file, 'name' => 'enc1:BBBB', 'type' => 'application/octet-stream', 'size' => 15]], 'next' => null], $listed);

        // Another member only reads: it can't replace.
        $space = str_repeat('s', 22);
        $this->push($space, [self::change('c1', $space, 1, ['name' => self::sealed()], 'space')]);
        $this->mark($space, false);
        $grace = $this->setUpUser($this->token, 'grace@example.com', 'Grace');
        $this->request('POST', "/api/spaces/{$space}/members", $this->auth(), ['user' => $grace['id'], 'role' => 'editor']);
        $byGrace = $this->request('POST', "/api/spaces/{$space}/versions", ['Authorization' => "Bearer {$grace['token']}"], [
            'versions' => [['id' => str_pad('v2', 22, 'x'), 'page' => 'p1', 'madeAt' => 1_000, 'snapshot' => ['enc' => 'enc1:AAAA']]],
            'replace' => true,
        ]);
        self::assertSame(403, $byGrace->getStatusCode());
    }

    public function testFindsTheFilesSealedRecordsAndVersionsUse(): void
    {
        $id = str_pad('f1', 22, 'x');
        self::assertSame([$id], FileTrash::uses('block', (string) json_encode(['props' => self::sealed(), 'files' => [$id]])));
        self::assertSame([], FileTrash::uses('block', (string) json_encode(['props' => self::sealed(), 'files' => [$id], 'deleted' => true])));
        self::assertSame([$id], FileTrash::uses('page', (string) json_encode(['v_x' => self::sealed(), 'files' => [$id, 'not an id']])));
        self::assertSame([$id], FileTrash::snapshotRefs((string) json_encode(['enc' => self::sealed(), 'files' => [$id]])));
    }

    public function testResetDeletesWhatsEncryptedAndStartsOver(): void
    {
        $this->start();
        $this->push($this->space, [self::change('c1', 'p1', 1, ['title' => self::sealed(), 'parent' => null], 'page')]);
        self::assertSame(422, $this->post('reset', ['salt' => self::SALT, 'check' => 'enc1:no'])->getStatusCode());

        $other = 'enc1:' . str_repeat('Z', 60);
        self::assertSame(['state' => 'enabling', 'salt' => 'ZZZZZZZZZZZZZZZZZZZZZZ', 'check' => $other], self::json($this->post('reset', ['salt' => 'ZZZZZZZZZZZZZZZZZZZZZZ', 'check' => $other])));
        self::assertSame([0], $this->column('SELECT COUNT(*) FROM records'));
        // A device that pulled less starts over from the records, which are gone.
        self::assertTrue(self::json($this->request('GET', "/api/spaces/{$this->space}/changes?after=0", $this->auth()))['reset'] ?? false);
    }

    /** @return array<string, string> */
    private function auth(): array
    {
        return ['Authorization' => "Bearer {$this->token}"];
    }

    /** @param array<string, mixed>|null $json */
    private function post(string $action, ?array $json = null): ResponseInterface
    {
        return $this->request('POST', "/api/encryption/{$action}", $this->auth(), $json);
    }

    private function start(): ResponseInterface
    {
        return $this->post('start', ['salt' => self::SALT, 'check' => self::check()]);
    }

    private function mark(string $space, bool $encrypted): ResponseInterface
    {
        return $this->request('PUT', "/api/spaces/{$space}/encryption", $this->auth(), ['encrypted' => $encrypted]);
    }

    /** @return list<array<string, mixed>> */
    private function spaces(): array
    {
        $spaces = self::json($this->request('GET', '/api/spaces', $this->auth()))['spaces'];
        self::assertIsArray($spaces);

        /** @var list<array<string, mixed>> $spaces */
        return $spaces;
    }

    /** @param list<string> $changes JSON */
    private function push(string $space, array $changes): ResponseInterface
    {
        return $this->request('POST', "/api/spaces/{$space}/changes", $this->auth(), body: '{"changes":[' . implode(',', $changes) . ']}');
    }

    /** @param array<string, mixed> $set */
    private static function change(string $id, string $record, int $wall, array $set, string $type = 'block'): string
    {
        return (string) json_encode([
            'id' => str_pad($id, 22, 'x'),
            'record' => $record,
            'type' => $type,
            'set' => $set,
            'hlc' => sprintf('%015d-0000-aaaaaaaaaaaaaaaa', $wall),
        ]);
    }

    private static function check(): string
    {
        return 'enc1:' . str_repeat('C', 50);
    }

    private static function sealed(): string
    {
        return 'enc1:' . str_repeat('S', 40);
    }
}
