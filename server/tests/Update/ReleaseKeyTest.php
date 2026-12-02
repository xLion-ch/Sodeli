<?php

declare(strict_types=1);

namespace Sodeli\Tests\Update;

use PHPUnit\Framework\TestCase;
use Sodeli\Update\ReleaseKey;

final class ReleaseKeyTest extends TestCase
{
    public function testVerifiesOnlySignaturesOfItsKeysOrTheOneGiven(): void
    {
        $pair = sodium_crypto_sign_keypair();
        $signature = base64_encode(sodium_crypto_sign_detached('the manifest', sodium_crypto_sign_secretkey($pair)));
        $key = base64_encode(sodium_crypto_sign_publickey($pair));

        self::assertFalse(ReleaseKey::verifies('the manifest', $signature));
        self::assertTrue(ReleaseKey::verifies('the manifest', $signature, $key));
        self::assertFalse(ReleaseKey::verifies('another manifest', $signature, $key));
        self::assertFalse(ReleaseKey::verifies('the manifest', 'not base64!', $key));
        self::assertFalse(ReleaseKey::verifies('the manifest', base64_encode('too short'), $key));
    }

    public function testIsTheKeySodeliInstallPhpVerifiesWith(): void
    {
        $installer = (string) file_get_contents(dirname(__DIR__, 2) . '/install/sodeli-install.php');

        foreach (ReleaseKey::KEYS as $key) {
            self::assertStringContainsString("'{$key}'", $installer);
        }
        self::assertSame(count(ReleaseKey::KEYS), preg_match_all("/^\\s+'[A-Za-z0-9+\\/]{43}=',$/m", $installer));
    }
}
