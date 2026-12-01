<?php

declare(strict_types=1);

namespace Sodeli\Tests;

final class FileTrashTest extends DatabaseTestCase
{
    private string $token;

    private string $space;

    private int $wall = 1;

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

    public function testTrashesAFileNoBlockUsesAndTakesItBackWhenOneDoesAgain(): void
    {
        $file = self::id('photo');
        $this->block('b1', $file);
        $this->upload($file);
        self::assertSame([null], $this->trashedAt($file));

        // A page in the page trash still uses its blocks' files.
        $this->push('p', '{"deleted":true}', 'page');
        self::assertSame([null], $this->trashedAt($file));

        $this->push('b1', '{"deleted":true}');
        self::assertNotNull($this->trashedAt($file)[0]);

        // Undone: back.
        $this->push('b1', '{"deleted":false}');
        self::assertSame([null], $this->trashedAt($file));

        // Another block uses it too: one going isn't enough.
        $this->block('b2', $file);
        $this->push('b1', '{"props":{"url":"","name":""}}');
        self::assertSame([null], $this->trashedAt($file));
        $this->push('b2', '{"deleted":true}');
        self::assertNotNull($this->trashedAt($file)[0]);
    }

    public function testAKeptVersionUsesAFileTooButAPagesCoverDoesNot(): void
    {
        $cover = self::id('cover');
        $image = self::id('image');
        $this->push('p', sprintf('{"title":"Garden","cover":"sodeli-file:%s"}', $cover), 'page');
        $this->block('b1', $image);
        $this->upload($cover);
        $this->upload($image);
        // Pages no longer show covers: one is no use, in the page or in a version.
        self::assertNotNull($this->trashedAt($cover)[0]);
        $now = (int) (microtime(true) * 1000);
        $this->versions([sprintf(
            '{"id":"%s","page":"p","madeAt":%d,"snapshot":{"title":"Garden","cover":"sodeli-file:%s","blocks":[{"props":{"url":"sodeli-file:%s"}}]}}',
            self::id('v1'),
            $now,
            $cover,
            $image,
        )]);

        $this->push('b1', '{"deleted":true}');

        self::assertNotNull($this->trashedAt($cover)[0]);
        self::assertSame([null], $this->trashedAt($image));
    }

    public function testTheMigrationTrashesImagesOnlyCoversUsed(): void
    {
        $only = self::id('only');
        $inBlock = self::id('inblock');
        $inVersion = self::id('inversion');
        $this->upload($only);
        $this->upload($inBlock);
        $this->upload($inVersion);
        $this->pdo->exec('UPDATE files SET trashed_at = NULL, last_record_id = NULL, last_record_type = NULL');
        // As a server had them before: covers, one image also in a block, one also in a version's blocks.
        foreach (['p1' => $only, 'p2' => $inBlock, 'p3' => $inVersion] as $page => $file) {
            $this->pdo->prepare("INSERT INTO records (space_id, id, type, fields, stamps, updated_seq) VALUES (?, ?, 'page', ?, '{}', 0)")
                ->execute([$this->space, $page, sprintf('{"title":"%s","cover":"sodeli-file:%s"}', $page, $file)]);
        }
        $this->pdo->prepare("INSERT INTO records (space_id, id, type, fields, stamps, updated_seq) VALUES (?, 'b9', 'block', ?, '{}', 0)")
            ->execute([$this->space, sprintf('{"page":"p2","props":{"url":"sodeli-file:%s"}}', $inBlock)]);
        $now = (int) (microtime(true) * 1000);
        $this->versions([sprintf(
            '{"id":"%s","page":"p3","madeAt":%d,"snapshot":{"title":"p3","cover":"sodeli-file:%s","blocks":[{"props":{"url":"sodeli-file:%s"}}]}}',
            self::id('v9'),
            $now,
            $only,
            $inVersion,
        )]);
        $this->pdo->exec('UPDATE files SET trashed_at = NULL, last_record_id = NULL, last_record_type = NULL');

        $statements = require __DIR__ . '/../migrations/0017_trash_cover_images.php';
        self::assertIsArray($statements);
        foreach ($statements as $statement) {
            self::assertIsString($statement);
            $this->pdo->exec($statement);
        }

        self::assertSame(
            [$only],
            $this->column("SELECT id FROM files WHERE trashed_at IS NOT NULL AND last_record_id = 'p1' AND last_record_type = 'page'"),
        );
        self::assertSame([null], $this->trashedAt($inBlock));
        self::assertSame([null], $this->trashedAt($inVersion));
    }

    public function testADatabaseRowsCellsUseFiles(): void
    {
        $photo = self::id('photo');
        $manual = self::id('manual');
        $this->push('row', sprintf(
            '{"title":"Tulips","v_images":[{"url":"sodeli-file:%s","name":"tulips.jpg"}],"v_files":[{"url":"sodeli-file:%s","name":"manual.pdf"}]}',
            $photo,
            $manual,
        ), 'page');
        $this->upload($photo);
        $this->upload($manual);
        self::assertSame([null], $this->trashedAt($photo));
        self::assertSame([null], $this->trashedAt($manual));

        // A text that merely names a file doesn't use it.
        $this->push('row', sprintf('{"v_images":[],"v_note":"sodeli-file:%s"}', $photo), 'page');
        self::assertNotNull($this->trashedAt($photo)[0]);
        self::assertSame([null], $this->trashedAt($manual));
    }

    public function testAPageDeletedForGoodLosesItsVersionsAndTheirFiles(): void
    {
        $image = self::id('old');
        $this->push('p', '{"title":"Garden"}', 'page');
        $this->upload($image);
        $now = (int) (microtime(true) * 1000);
        $this->versions([sprintf('{"id":"%s","page":"p","madeAt":%d,"snapshot":{"title":"Garden","blocks":[{"props":{"url":"sodeli-file:%s"}}]}}', self::id('v1'), $now, $image)]);
        self::assertSame([null], $this->trashedAt($image));

        $this->push('p', '{"purged":true,"deleted":true,"title":""}', 'page');

        self::assertSame([], $this->column("SELECT id FROM versions WHERE page_id = 'p'"));
        self::assertNotNull($this->trashedAt($image)[0]);

        // A version a device made before it heard isn't kept.
        $this->versions([sprintf('{"id":"%s","page":"p","madeAt":%d,"snapshot":{"title":"Garden","blocks":[]}}', self::id('v2'), $now)]);
        self::assertSame([], $this->column("SELECT id FROM versions WHERE page_id = 'p'"));
    }

    public function testTrashesAFileNothingUsesAsItArrives(): void
    {
        $file = self::id('orphan');
        $this->upload($file);

        self::assertNotNull($this->trashedAt($file)[0]);
    }

    public function testTakesBackAFileWhenAVersionThatUsesItArrives(): void
    {
        $file = self::id('restored');
        $this->upload($file);
        $now = (int) (microtime(true) * 1000);
        $this->versions([sprintf('{"id":"%s","page":"p","madeAt":%d,"snapshot":{"blocks":[{"props":{"url":"sodeli-file:%s"}}]}}', self::id('v1'), $now, $file)]);

        self::assertSame([null], $this->trashedAt($file));
    }

    public function testTrashesAFileOnlyAPrunedVersionUsed(): void
    {
        $file = self::id('old');
        $this->upload($file);
        $now = (int) (microtime(true) * 1000);
        // Noon (UTC) 40 days ago, so the hours added below stay on that day whenever the tests run.
        $old = intdiv($now, 86_400_000) * 86_400_000 - 40 * 86_400_000 + 43_200_000;
        $snapshot = sprintf('{"blocks":[{"props":{"url":"sodeli-file:%s"}}]}', $file);
        $this->versions([sprintf('{"id":"%s","page":"p","madeAt":%d,"snapshot":%s}', self::id('morning'), $old, $snapshot)]);
        self::assertSame([null], $this->trashedAt($file));

        // The last of that day is kept, and the one before pruned.
        $this->versions([sprintf('{"id":"%s","page":"p","madeAt":%d,"snapshot":{"blocks":[]}}', self::id('evening'), $old + 3_600_000)]);
        self::assertNotNull($this->trashedAt($file)[0]);

        // One that's pruned as it arrives brings nothing back.
        $this->versions([sprintf('{"id":"%s","page":"p","madeAt":%d,"snapshot":%s}', self::id('noon'), $old + 1_800_000, $snapshot)]);
        self::assertNotNull($this->trashedAt($file)[0]);
    }

    public function testDeletesFilesThatHaveBeenInTheTrashForThirtyDaysAsSomethingIsPushed(): void
    {
        $old = self::id('old');
        $recent = self::id('recent');
        $this->upload($old);
        $this->upload($recent);
        $this->pdo->exec("UPDATE files SET trashed_at = UTC_TIMESTAMP() - INTERVAL 31 DAY WHERE id = '{$old}'");
        $this->pdo->exec("UPDATE files SET trashed_at = UTC_TIMESTAMP() - INTERVAL 29 DAY WHERE id = '{$recent}'");

        $this->push('b1', '{"kind":"paragraph"}');

        self::assertSame([$recent], $this->column('SELECT id FROM files'));
        self::assertFileDoesNotExist("{$this->root}/var/files/{$this->space}/{$old}");
        self::assertFileExists("{$this->root}/var/files/{$this->space}/{$recent}");
    }

    public function testListsTheTrashWithWhereEachFileWasAndDeletesOneNow(): void
    {
        $file = self::id('photo');
        $kept = self::id('kept');
        $this->block('b1', $file);
        $this->upload($file);
        $this->push('p', sprintf('{"v_photos":[{"url":"sodeli-file:%s","name":"kept.png"}]}', $kept), 'page');
        $this->upload($kept);
        $this->push('b1', '{"deleted":true}');
        $orphan = self::id('orphan');
        $this->upload($orphan);
        $theirs = str_repeat('t', 22);
        $this->pdo->exec("INSERT INTO spaces (id, created_at) VALUES ('{$theirs}', UTC_TIMESTAMP())");
        $this->pdo->exec("INSERT INTO files (space_id, id, name, type, size, created_at, trashed_at) VALUES ('{$theirs}', '{$theirs}', 'x', 'text/plain', 1, UTC_TIMESTAMP(), UTC_TIMESTAMP())");

        $listed = self::json($this->request('GET', '/api/files/trash', $this->auth()))['files'];
        self::assertIsArray($listed);
        $byId = array_column($listed, null, 'id');
        self::assertSame([$file, $orphan], array_values(array_intersect([$file, $orphan, $kept, $theirs], array_keys($byId))));
        self::assertIsArray($byId[$file]);
        self::assertSame(['b1', 'block', 'a.png', 'image/png', 3, $this->space], [$byId[$file]['record'], $byId[$file]['recordType'], $byId[$file]['name'], $byId[$file]['type'], $byId[$file]['size'], $byId[$file]['space']]);
        self::assertIsString($byId[$file]['trashedAt']);
        self::assertIsString($byId[$file]['deletesAt']);
        self::assertSame(30 * 86400, strtotime($byId[$file]['deletesAt']) - strtotime($byId[$file]['trashedAt']));
        self::assertIsArray($byId[$orphan]);
        self::assertNull($byId[$orphan]['record']);

        $delete = fn(string $id, string $space): int => $this->request('DELETE', "/api/spaces/{$space}/files/{$id}", $this->auth())->getStatusCode();
        self::assertSame(409, $delete($kept, $this->space));
        self::assertSame(404, $delete($theirs, $theirs));
        self::assertSame(204, $delete($file, $this->space));
        self::assertSame(404, $delete($file, $this->space));
        self::assertFileDoesNotExist("{$this->root}/var/files/{$this->space}/{$file}");
        self::assertSame([$kept, $orphan], $this->column("SELECT id FROM files WHERE space_id = '{$this->space}' ORDER BY id"));
    }

    /** @return array<string, string> */
    private function auth(): array
    {
        return ['Authorization' => "Bearer {$this->token}"];
    }

    private function block(string $record, string $file): void
    {
        $this->push($record, sprintf('{"page":"p","kind":"image","props":{"url":"sodeli-file:%s","name":"a.png"}}', $file));
    }

    private function push(string $record, string $set, string $type = 'block'): void
    {
        $change = sprintf('{"id":"%s","record":"%s","type":"%s","set":%s,"hlc":"%015d-0000-aaaaaaaaaaaaaaaa"}', self::id('c' . $this->wall), $record, $type, $set, $this->wall++);
        $response = $this->request('POST', "/api/spaces/{$this->space}/changes", $this->auth(), body: '{"changes":[' . $change . ']}');
        self::assertSame(200, $response->getStatusCode(), (string) $response->getBody());
    }

    /** @param list<string> $versions JSON */
    private function versions(array $versions): void
    {
        $response = $this->request('POST', "/api/spaces/{$this->space}/versions", $this->auth(), body: '{"versions":[' . implode(',', $versions) . ']}');
        self::assertSame(200, $response->getStatusCode(), (string) $response->getBody());
    }

    private function upload(string $id): void
    {
        $response = $this->request('PUT', "/api/spaces/{$this->space}/files/{$id}", [...$this->auth(), 'Content-Type' => 'image/png', 'X-File-Name' => 'a.png'], body: 'png');
        self::assertSame(200, $response->getStatusCode(), (string) $response->getBody());
    }

    /** @return list<mixed> */
    private function trashedAt(string $id): array
    {
        return $this->column("SELECT trashed_at FROM files WHERE id = '{$id}'");
    }

    private static function id(string $name): string
    {
        return str_pad($name, 22, 'x');
    }
}
