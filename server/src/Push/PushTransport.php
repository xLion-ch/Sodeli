<?php

declare(strict_types=1);

namespace Sodeli\Push;

/** Sends a push service its request, and answers the status it gave, 0 when none was reached. */
interface PushTransport
{
    /** @param array<string, string> $headers */
    public function send(string $url, array $headers, string $body): int;
}
