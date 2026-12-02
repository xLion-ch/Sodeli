<?php

declare(strict_types=1);

namespace Sodeli\Tests\CalDav;

use Psr\Http\Message\ResponseInterface;
use Sodeli\CalDav\Recorder;
use Sodeli\Config;

/**
 * A CalDAV client's requests replayed in order (tests/fixtures/caldav-client/): discovering the account, syncs, and
 * an event made, changed and deleted, with what they leave in the database.
 */
final class CalDavClientTest extends CalDavTestCase
{
    private const string FOLDER = __DIR__ . '/../fixtures/caldav-client';

    private bool $record = false;

    public function testAnswersACalDavClient(): void
    {
        $manifest = json_decode((string) file_get_contents(self::FOLDER . '/manifest.json'), true, flags: JSON_THROW_ON_ERROR);
        self::assertIsArray($manifest);
        self::assertIsArray($manifest['requests']);
        foreach ($manifest['requests'] as $expected) {
            self::assertIsArray($expected);
            self::assertIsString($expected['file']);
            $response = $this->replay((string) file_get_contents(self::FOLDER . '/' . $expected['file']));
            $body = (string) $response->getBody();
            $what = "{$expected['file']}: {$body}";

            self::assertSame($expected['status'], $response->getStatusCode(), $what);
            foreach (is_array($expected['headers'] ?? null) ? $expected['headers'] : [] as $name => $value) {
                self::assertSame($value, $response->getHeaderLine((string) $name), "{$expected['file']}: {$name}");
            }
            foreach (is_array($expected['contains'] ?? null) ? $expected['contains'] : [] as $text) {
                self::assertIsString($text);
                self::assertStringContainsString($this->placeholders($text), $body, $what);
            }
            foreach (is_array($expected['excludes'] ?? null) ? $expected['excludes'] : [] as $text) {
                self::assertIsString($text);
                self::assertStringNotContainsString($this->placeholders($text), $body, $what);
            }
        }

        $made = $this->fields('6B9E1C52-3F0A-4D2E-9C1B-7A5D8E2F4B10');
        self::assertSame('Dentist', $made['title']);
        // An hour is no end.
        self::assertSame(['start' => '2026-12-10T10:00+01:00', 'end' => null], $made['v_due']);
        self::assertTrue($made['deleted']);
        $changed = $this->fields('r1');
        self::assertTrue($changed['v_done']);
        self::assertSame(['start' => '2026-12-02', 'end' => null], $changed['v_due']);
        self::assertSame(['Bring the X-rays'], $this->column("SELECT JSON_UNQUOTE(JSON_EXTRACT(fields, '$.content[0].text')) FROM records WHERE type = 'block'"));
    }

    public function testRecordsWhatItAnswers(): void
    {
        $this->record = true;

        $this->replay((string) file_get_contents(self::FOLDER . '/02-root.http'));
        $this->replay((string) file_get_contents(self::FOLDER . '/03-options.http'));

        $files = glob($this->root . '/var/caldav/*.http') ?: [];
        self::assertCount(2, $files);
        $recorded = (string) file_get_contents($files[0]);
        self::assertStringStartsWith("PROPFIND /caldav/ HTTP/1.1\n", $recorded);
        self::assertStringContainsString("Authorization: {auth}\n", $recorded);
        self::assertStringNotContainsString($this->password, $recorded);
        self::assertStringContainsString("\n" . Recorder::RESPONSE . "\nHTTP/1.1 207 ", $recorded);
        // A recording replays as it is.
        self::assertSame(207, $this->replay($recorded)->getStatusCode());
    }

    protected function config(): Config
    {
        $config = parent::config();

        return new Config($config->debug, $config->db, $config->setupCode, recordCalDav: $this->record);
    }

    /** Sends a request written as text, its placeholders replaced, the part from "### Response" on left out. */
    private function replay(string $text): ResponseInterface
    {
        $text = $this->placeholders(explode("\n" . Recorder::RESPONSE . "\n", $text)[0]);
        [$head, $body] = array_pad(explode("\n\n", str_replace("\r\n", "\n", $text), 2), 2, '');
        $lines = explode("\n", $head);
        [$method, $path] = explode(' ', array_shift($lines));
        $headers = [];
        foreach ($lines as $line) {
            [$name, $value] = explode(':', $line, 2);
            if (!in_array(strtolower($name), ['host', 'content-length'], true)) {
                $headers[$name] = trim($value);
            }
        }
        if (str_starts_with($body, 'BEGIN:VCALENDAR')) {
            $body = str_replace("\n", "\r\n", $body);
        }

        return $this->request($method, $path, $headers, body: $body === '' ? null : $body);
    }

    private function placeholders(string $text): string
    {
        $text = str_replace(
            ['{auth}', '{calendar}'],
            ['Basic ' . base64_encode("admin@example.com:{$this->password}"), "{$this->space}.cal"],
            $text,
        );

        return (string) preg_replace_callback(
            '/\{etag:([A-Za-z0-9_-]+)\}/',
            fn(array $match): string => $this->request('GET', "/caldav/calendars/{$this->space}.cal/{$match[1]}.ics", ['Authorization' => 'Basic ' . base64_encode("admin@example.com:{$this->password}")])->getHeaderLine('ETag'),
            $text,
        );
    }
}
