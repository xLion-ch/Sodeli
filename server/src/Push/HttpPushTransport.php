<?php

declare(strict_types=1);

namespace Sodeli\Push;

/** A push request over HTTPS, with curl. */
final readonly class HttpPushTransport implements PushTransport
{
    private const int TIMEOUT = 10;

    public function send(string $url, array $headers, string $body): int
    {
        $lines = [];
        foreach ($headers as $name => $value) {
            $lines[] = "{$name}: {$value}";
        }
        $curl = curl_init($url);
        curl_setopt_array($curl, [
            CURLOPT_POST => true,
            CURLOPT_HTTPHEADER => $lines,
            CURLOPT_POSTFIELDS => $body,
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_TIMEOUT => self::TIMEOUT,
            CURLOPT_PROTOCOLS => CURLPROTO_HTTPS,
            CURLOPT_FOLLOWLOCATION => false,
        ]);
        $answered = curl_exec($curl);

        return $answered === false ? 0 : curl_getinfo($curl, CURLINFO_RESPONSE_CODE);
    }
}
