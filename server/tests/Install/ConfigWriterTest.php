<?php

declare(strict_types=1);

namespace Sodeli\Tests\Install;

use PHPUnit\Framework\TestCase;
use Sodeli\Config;
use Sodeli\DatabaseConfig;
use Sodeli\Install\ConfigWriter;
use Sodeli\MailConfig;

final class ConfigWriterTest extends TestCase
{
    public function testWritesWhatConfigPhpReadsBack(): void
    {
        $config = self::load(ConfigWriter::render(
            new DatabaseConfig('db.example.com', 3307, 'sodeli', "o'brien", 'pa$$\'word'),
            new MailConfig('sodeli@example.com', 'Our Sodeli', 'smtp.example.com', 465, 'ssl', 'user', 'secret'),
            str_repeat('t', 40),
        ));

        self::assertSame(['db.example.com', 3307, 'sodeli', "o'brien", 'pa$$\'word'], [$config->db->host, $config->db->port, $config->db->name, $config->db->user, $config->db->password]);
        self::assertSame(['sodeli@example.com', 'Our Sodeli', 'smtp.example.com', 465, 'ssl', 'user', 'secret'], array_values((array) $config->mail));
        self::assertSame(str_repeat('t', 40), $config->cronToken);
        self::assertFalse($config->debug);
    }

    public function testWritesNoEmailsWithoutASender(): void
    {
        self::assertNull(self::load(ConfigWriter::render(new DatabaseConfig('h', 3306, 'n', 'u', ''), null, str_repeat('t', 40)))->mail);
    }

    public function testHasEverySettingOfConfigExamplePhp(): void
    {
        $written = self::values(ConfigWriter::render(new DatabaseConfig('h', 3306, 'n', 'u', ''), null, str_repeat('t', 40)));
        $example = require dirname(__DIR__, 2) . '/config.example.php';
        self::assertIsArray($example);

        self::assertSame(self::keys($example), self::keys($written));
    }

    private static function load(string $php): Config
    {
        $file = tempnam(sys_get_temp_dir(), 'sodeli-config-');
        self::assertIsString($file);
        file_put_contents($file, $php);
        try {
            return Config::fromFile($file);
        } finally {
            unlink($file);
        }
    }

    /** @return array<mixed> */
    private static function values(string $php): array
    {
        $file = tempnam(sys_get_temp_dir(), 'sodeli-config-');
        self::assertIsString($file);
        file_put_contents($file, $php);
        try {
            $values = require $file;
            self::assertIsArray($values);

            return $values;
        } finally {
            unlink($file);
        }
    }

    /**
     * @param array<mixed> $values
     *
     * @return list<string> every key, nested ones as "mail.smtp.host"
     */
    private static function keys(array $values, string $prefix = ''): array
    {
        $keys = [];
        foreach ($values as $key => $value) {
            $keys[] = $prefix . $key;
            if (is_array($value) && !array_is_list($value)) {
                $keys = [...$keys, ...self::keys($value, "{$prefix}{$key}.")];
            }
        }
        sort($keys);

        return $keys;
    }
}
