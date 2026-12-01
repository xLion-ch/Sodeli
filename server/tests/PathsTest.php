<?php

declare(strict_types=1);

namespace Sodeli\Tests;

use PHPUnit\Framework\TestCase;
use Sodeli\Paths;

final class PathsTest extends TestCase
{
    protected function tearDown(): void
    {
        putenv('SODELI_CONFIG');
    }

    public function testFindsConfigBesideSrcUnlessTheEnvironmentNamesAnother(): void
    {
        $paths = new Paths('/srv/sodeli');
        self::assertSame('/srv/sodeli/config.php', $paths->config());

        putenv('SODELI_CONFIG=/tmp/e2e/config.php');
        self::assertSame('/tmp/e2e/config.php', $paths->config());
    }
}
