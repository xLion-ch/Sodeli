<?php

declare(strict_types=1);

namespace Sodeli\Tests;

use PHPUnit\Framework\TestCase;
use Sodeli\Config;
use Sodeli\DatabaseConfig;
use Sodeli\Mail\Emails;
use Sodeli\Mail\Language;
use Sodeli\Mail\Mailer;
use Sodeli\Mail\Message;
use Sodeli\MailConfig;

final class MailTest extends TestCase
{
    public function testPicksTheLanguageAnAcceptLanguageHeaderPrefers(): void
    {
        self::assertSame('de', Language::fromHeader('de-CH,de;q=0.9,en;q=0.8'));
        self::assertSame('fr', Language::fromHeader('es-ES, fr-CH;q=0.8, en;q=0.7'));
        self::assertSame('it', Language::fromHeader('en;q=0.5, it'));
        self::assertSame('en', Language::fromHeader('es, pt;q=0.9'));
        self::assertSame('en', Language::fromHeader(''));
        self::assertSame('en', Language::fromHeader('de;q=0'));
        self::assertSame('de', Language::of('de-CH'));
        self::assertSame('en', Language::of(42));
    }

    public function testEveryLanguageHasEveryTextWithTheSameValues(): void
    {
        $texts = Emails::texts();
        self::assertSame(Language::ALL, array_keys($texts));
        $braces = static fn(string $text): array => preg_match_all('/\{(\w+)\}/', $text, $matches) > 0 ? array_values(array_unique($matches[1])) : [];
        foreach ($texts as $language => $byId) {
            self::assertSame(array_keys($texts['en']), array_keys($byId), $language);
            foreach ($byId as $id => $text) {
                $expected = $braces($texts['en'][$id]);
                $actual = $braces($text);
                sort($expected);
                sort($actual);
                self::assertSame($expected, $actual, "{$language} {$id}");
            }
        }
    }

    public function testWritesTheEmailsInTheRecipientsLanguage(): void
    {
        $invitation = Emails::invitation('de', 'grace@example.com', 'Ada', 'sodeli.test', 'https://sodeli.test/join/abc', 7);
        self::assertSame('Ada lädt dich zu Sodeli ein', $invitation->subject);
        self::assertStringContainsString("innert 7 Tagen mit diesem Link. Er funktioniert einmal:\nhttps://sodeli.test/join/abc\n", $invitation->body);

        $shared = Emails::shared('fr', 'grace@example.com', 'Grace', "Ada\nLovelace", '', 'reader', 'https://sodeli.test/');
        // A subject is one line; a space without a name is untitled.
        self::assertSame('Ada Lovelace a partagé « Sans titre » avec vous', $shared->subject);
        self::assertStringContainsString('en tant que lecteur', $shared->body);
        self::assertSame('Grace', $shared->toName);

        $reminder = Emails::reminder('it', 'grace@example.com', 'Grace', '', 'Spesa', 'https://sodeli.test/spaces/s/pages/p');
        self::assertSame('Promemoria: Spesa', $reminder->subject);
    }

    public function testReadsTheMailSettings(): void
    {
        self::assertNull(MailConfig::fromArray(null));
        self::assertNull(MailConfig::fromArray(['from' => '', 'smtp' => ['host' => 'smtp.example.com']]));
        $mail = MailConfig::fromArray(['from' => 'sodeli@example.com', 'smtp' => ['host' => 'smtp.example.com', 'encryption' => 'ssl', 'username' => 'u', 'password' => 'p']]);
        self::assertNotNull($mail);
        self::assertSame(['sodeli@example.com', 'Sodeli', 'smtp.example.com', 465, 'ssl'], [$mail->from, $mail->fromName, $mail->host, $mail->port, $mail->encryption]);
        $local = MailConfig::fromArray(['from' => 'sodeli@example.com', 'from_name' => 'Family', 'smtp' => ['host' => '']]);
        self::assertNotNull($local);
        self::assertSame(['Family', null, 587], [$local->fromName, $local->host, $local->port]);

        $this->expectException(\RuntimeException::class);
        MailConfig::fromArray(['from' => 'not an address']);
    }

    public function testSendsNothingWithoutASenderAndLogsWhatFails(): void
    {
        $transport = new FakeMailTransport();
        $message = new Message('grace@example.com', 'Grace', 'Hello', 'Hello');
        $db = new DatabaseConfig('127.0.0.1', 1, 'none', 'none', 'none');

        $off = new Mailer(new Config(false, $db), $transport);
        self::assertFalse($off->enabled());
        self::assertFalse($off->send($message));
        self::assertSame([], $transport->sent);

        $on = new Mailer(new Config(false, $db, mail: new MailConfig('sodeli@example.com')), $transport);
        self::assertTrue($on->enabled());
        self::assertTrue($on->send($message));
        self::assertSame([$message], $transport->sent);

        $transport->failing = true;
        $log = ini_set('error_log', '/dev/null');
        try {
            self::assertFalse($on->send($message));
        } finally {
            ini_set('error_log', $log === false ? '' : $log);
        }
    }
}
