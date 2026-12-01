<?php

declare(strict_types=1);

namespace Sodeli\Http;

use Psr\Http\Message\ServerRequestInterface;

final class ClientAddress
{
    /**
     * The address the request came from, as the web server saw it. Proxy headers are ignored, since anyone can send
     * them: on a shared webspace, REMOTE_ADDR is the client's.
     */
    public static function of(ServerRequestInterface $request): string
    {
        $address = $request->getServerParams()['REMOTE_ADDR'] ?? null;

        return is_string($address) && $address !== '' ? $address : 'unknown';
    }
}
