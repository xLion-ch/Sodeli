<?php

declare(strict_types=1);

namespace Sodeli\Tests\Push;

use PHPUnit\Framework\TestCase;
use Sodeli\Push\Base64Url;
use Sodeli\Push\EcKeys;
use Sodeli\Push\Subscription;
use Sodeli\Push\VapidKeys;
use Sodeli\Push\WebPush;

final class WebPushTest extends TestCase
{
    /** RFC 8291, appendix A: the example's keys, salt and message, and what they encrypt to. */
    public function testEncryptsAsTheRfcsExample(): void
    {
        $body = WebPush::encrypt(
            'When I grow up, I want to be a watermelon',
            self::decode('BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4'),
            self::decode('BTBZMqHH6r4Tts7J_aSIgg'),
            EcKeys::privateKey(self::decode('yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw')),
            self::decode('DGv6ra1nlYgDCS1FRnbzlw'),
        );

        self::assertSame(
            'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN',
            Base64Url::encode($body),
        );
    }

    public function testSignsTheVapidTokenForTheEndpointsOrigin(): void
    {
        $pair = EcKeys::generate();
        $push = new WebPush(new VapidKeys($pair['private'], $pair['public']));
        $browser = EcKeys::generate();
        $subscription = new Subscription(1, 'https://fcm.googleapis.com/fcm/send/abc', $browser['public'], random_bytes(16));

        $request = $push->request($subscription, '{"title":"Milk"}', 'https://sodeli.example', 1_000_000);

        self::assertSame('https://fcm.googleapis.com/fcm/send/abc', $request['url']);
        self::assertSame('aes128gcm', $request['headers']['Content-Encoding']);
        if (preg_match('/^vapid t=([\w-]+)\.([\w-]+)\.([\w-]+), k=([\w-]+)$/', $request['headers']['Authorization'], $match) !== 1) {
            self::fail("Not a VAPID header: {$request['headers']['Authorization']}");
        }
        self::assertSame(['aud' => 'https://fcm.googleapis.com', 'exp' => 1_000_000 + 43_200, 'sub' => 'https://sodeli.example'], json_decode(self::decode($match[2]), true));
        self::assertSame($pair['public'], self::decode($match[4]));
        $key = EcKeys::publicKey($pair['public']);
        self::assertNotNull($key);
        self::assertSame(1, openssl_verify("{$match[1]}.{$match[2]}", EcKeys::signatureToDer(self::decode($match[3])), $key, OPENSSL_ALGO_SHA256));
        // The body: salt, record size, the ephemeral key, then the payload and its delimiter, with GCM's tag.
        self::assertSame(16 + 4 + 1 + 65 + strlen('{"title":"Milk"}') + 1 + 16, strlen($request['body']));
    }

    private static function decode(string $text): string
    {
        $bytes = Base64Url::decode($text);
        self::assertNotNull($bytes);

        return $bytes;
    }
}
