<?php

declare(strict_types=1);

namespace Sodeli\Tests;

use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;
use Sodeli\Config;

final class ConfigTest extends TestCase
{
    /** @return iterable<string, array{mixed, string|null}> */
    public static function cronTokens(): iterable
    {
        yield 'unset' => [null, null];
        yield 'empty' => ['', null];
        yield 'too short' => ['fifteen chars..', null];
        yield 'long enough, trimmed' => [' sixteen chars... ', 'sixteen chars...'];
        yield 'not a string' => [1234567890123456, null];
    }

    /** @return iterable<string, array{mixed, list<string>}> */
    public static function fileBlocks(): iterable
    {
        yield 'unset' => [null, ['image', 'video', 'audio', 'file']];
        yield 'some, in the editor\'s order' => [['file', 'image'], ['image', 'file']];
        yield 'unknown ones left out' => [['image', 'table', 1], ['image']];
        yield 'none' => [[], []];
        yield 'not a list' => ['image', ['image', 'video', 'audio', 'file']];
    }

    /** @param list<string> $expected */
    #[DataProvider('fileBlocks')]
    public function testTakesTheFileBlocksItKnows(mixed $value, array $expected): void
    {
        self::assertSame($expected, $this->load(['files' => ['blocks' => $value]])->files->blocks);
    }

    public function testTakesTheFileLimitsInMegabytesOrNoneAtAll(): void
    {
        $default = $this->load([])->files;
        self::assertSame([50 * 1048576, 2048 * 1048576, 10240 * 1048576], [$default->maxFileBytes, $default->maxAccountBytes, $default->maxServerBytes]);

        $files = $this->load(['files' => ['max_file_mb' => 5, 'max_account_mb' => null, 'max_server_mb' => 'lots']])->files;
        self::assertSame([5 * 1048576, null, 10240 * 1048576], [$files->maxFileBytes, $files->maxAccountBytes, $files->maxServerBytes]);
    }

    public function testKeepsFilesInTheTrashForThirtyDaysUnlessConfigPhpSaysOtherwise(): void
    {
        self::assertSame(30, $this->load([])->files->trashDays);
        self::assertSame(7, $this->load(['files' => ['trash_days' => 7]])->files->trashDays);
        self::assertSame(30, $this->load(['files' => ['trash_days' => 0]])->files->trashDays);
    }

    #[DataProvider('cronTokens')]
    public function testTakesACronTokenOfSixteenCharactersOrMore(mixed $value, ?string $expected): void
    {
        self::assertSame($expected, $this->load(['cron_token' => $value])->cronToken);
    }

    public function testTakesTheRemindersTokenOfOlderConfigsAsTheCronToken(): void
    {
        self::assertSame('an older token, long', $this->load(['reminders_token' => 'an older token, long'])->cronToken);
        self::assertSame('the cron token, long', $this->load(['cron_token' => 'the cron token, long', 'reminders_token' => 'an older token, long'])->cronToken);
    }

    /** @param array<string, mixed> $values config.php's, besides its db */
    private function load(array $values): Config
    {
        $file = tempnam(sys_get_temp_dir(), 'sodeli-config-');
        self::assertIsString($file);
        $values = ['db' => ['host' => 'h', 'name' => 'n', 'user' => 'u', 'password' => 'p'], ...$values];
        file_put_contents($file, '<?php return ' . var_export($values, true) . ';');

        try {
            return Config::fromFile($file);
        } finally {
            unlink($file);
        }
    }
}
