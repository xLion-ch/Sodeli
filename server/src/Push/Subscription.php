<?php

declare(strict_types=1);

namespace Sodeli\Push;

/** A browser's push subscription: where to send, its public key (65 bytes) and auth secret (16 bytes). */
final readonly class Subscription
{
    public function __construct(
        public int $deviceId,
        public string $endpoint,
        public string $p256dh,
        #[\SensitiveParameter]
        public string $auth,
    ) {}
}
