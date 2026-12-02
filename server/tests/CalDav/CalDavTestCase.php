<?php

declare(strict_types=1);

namespace Sodeli\Tests\CalDav;

use Psr\Http\Message\ResponseInterface;
use Sodeli\Tests\DatabaseTestCase;

/**
 * A space with a database of tasks and a calendar of it, made through the API as the app makes them, and CalDAV
 * requests with a calendar password.
 */
abstract class CalDavTestCase extends DatabaseTestCase
{
    protected string $token;
    protected string $space;
    protected string $password;
    private int $changes = 0;

    protected function setUp(): void
    {
        parent::setUp();
        $this->token = $this->setUpAdmin();
        $spaces = self::json($this->request('GET', '/api/spaces', ['Authorization' => "Bearer {$this->token}"]))['spaces'];
        self::assertIsArray($spaces);
        self::assertIsArray($spaces[0]);
        self::assertIsString($spaces[0]['id']);
        $this->space = $spaces[0]['id'];
        $password = self::json($this->request('POST', '/api/calendar-passwords', ['Authorization' => "Bearer {$this->token}"], ['name' => 'iPhone', 'password' => 'a long password']))['password'];
        self::assertIsString($password);
        $this->password = $password;
        $this->setUpTasks();
    }

    /** The database of tasks, with its calendar, in $this->space. */
    protected function setUpTasks(): void
    {
        $this->push([
            ['db', 'page', ['title' => 'Tasks', 'kind' => 'database', 'parent' => null, 'position' => 'V']],
            ['due', 'property', ['database' => 'db', 'name' => 'Due', 'type' => 'date', 'position' => 'a']],
            ['done', 'property', ['database' => 'db', 'name' => 'Done', 'type' => 'checkbox', 'position' => 'b']],
            ['status', 'property', ['database' => 'db', 'name' => 'Status', 'type' => 'select', 'position' => 'c', 'options' => [
                ['id' => 'open', 'name' => 'Open', 'color' => 'blue'],
                ['id' => 'closed', 'name' => 'Closed', 'color' => 'green'],
            ]]],
            ['r1', 'page', ['title' => 'Buy milk', 'parent' => 'db', 'position' => 'a', 'v_due' => ['start' => '2026-12-01', 'end' => null], 'v_status' => 'open']],
            ['r2', 'page', ['title' => 'Call Anna', 'parent' => 'db', 'position' => 'b', 'v_due' => ['start' => '2026-12-03T14:30+01:00', 'end' => null], 'v_done' => true, 'v_status' => 'open']],
            ['r3', 'page', ['title' => 'Someday', 'parent' => 'db', 'position' => 'c']],
            ['cal', 'calendar', [
                'database' => 'db',
                'name' => 'Open tasks',
                'date' => 'due',
                'filters' => [['column' => 'status', 'op' => 'is', 'value' => 'open']],
                'title' => [['column' => 'done'], ' ', ['column' => 'title']],
                'values' => new \stdClass(),
                'color' => 'red',
                'position' => 'V',
            ]],
        ]);
    }

    /**
     * Pushes records' fields as the app's device, each a change of its own.
     *
     * @param list<array{string, string, array<string, mixed>}> $records
     */
    protected function push(array $records, ?string $token = null): void
    {
        $changes = [];
        foreach ($records as [$id, $type, $set]) {
            $this->changes++;
            $changes[] = [
                'id' => str_pad((string) $this->changes, 22, 'c', STR_PAD_LEFT),
                'record' => $id,
                'type' => $type,
                'set' => $set,
                'hlc' => sprintf('%015d-%04d-00000000000000aa', (int) (microtime(true) * 1000) - 60_000, $this->changes),
            ];
        }
        $response = $this->request('POST', "/api/spaces/{$this->space}/changes", ['Authorization' => 'Bearer ' . ($token ?? $this->token)], ['changes' => $changes]);
        self::assertSame(200, $response->getStatusCode(), (string) $response->getBody());
    }

    /** @param array<string, string> $headers */
    protected function dav(string $method, string $path, string $body = '', array $headers = [], ?string $password = null): ResponseInterface
    {
        $headers += ['Authorization' => 'Basic ' . base64_encode('admin@example.com:' . ($password ?? $this->password))];
        if ($body !== '' && !isset($headers['Content-Type'])) {
            $headers['Content-Type'] = str_starts_with($body, 'BEGIN:') ? 'text/calendar; charset=utf-8' : 'text/xml; charset=utf-8';
        }

        return $this->request($method, $path, $headers, body: $body === '' ? null : $body);
    }

    /** The calendar's address. */
    protected function calendar(): string
    {
        return "/caldav/calendars/{$this->space}.cal/";
    }

    /**
     * A record's fields as the server has them now.
     *
     * @return array<string, mixed>
     */
    protected function fields(string $id): array
    {
        $json = $this->column("SELECT fields FROM records WHERE id = '{$id}'")[0] ?? null;
        self::assertIsString($json);
        $fields = json_decode($json, true);
        self::assertIsArray($fields);

        /** @var array<string, mixed> $fields */
        return $fields;
    }

    protected static function xml(ResponseInterface $response): \DOMXPath
    {
        $document = new \DOMDocument();
        self::assertTrue($document->loadXML((string) $response->getBody()), (string) $response->getBody());
        $xpath = new \DOMXPath($document);
        $xpath->registerNamespace('d', 'DAV:');
        $xpath->registerNamespace('c', 'urn:ietf:params:xml:ns:caldav');
        $xpath->registerNamespace('cs', 'http://calendarserver.org/ns/');
        $xpath->registerNamespace('a', 'http://apple.com/ns/ical/');

        return $xpath;
    }

    /** @return list<string> the text of every node the expression finds */
    protected static function texts(\DOMXPath $xpath, string $expression): array
    {
        $texts = [];
        foreach ($xpath->query($expression) ?: [] as $node) {
            assert($node instanceof \DOMNode);
            $texts[] = $node->textContent;
        }

        return $texts;
    }
}
