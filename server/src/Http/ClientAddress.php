<?php

declare(strict_types=1);

namespace Sodeli\Http;

use Psr\Http\Message\ServerRequestInterface;

final class ClientAddress
{
    /**
     * The address the request came from, as the web server saw it, as limits count it: an IPv4 address as it is, an
     * IPv6 address by its /64, which one connection usually has whole, so that it can't make up a new address for
     * each attempt. Proxy headers are ignored, since anyone can send them: on a shared webspace, REMOTE_ADDR is the
     * client's.
     */
    public static function of(ServerRequestInterface $request): string
    {
        $address = $request->getServerParams()['REMOTE_ADDR'] ?? null;

        return is_string($address) && $address !== '' ? self::range($address) : 'unknown';
    }

    /** An IPv6 address's /64, "2001:db8:1:2::/64"; an IPv4 address, or one mapped into IPv6, as it is. */
    public static function range(string $address): string
    {
        $bytes = @inet_pton($address);
        if ($bytes === false || strlen($bytes) !== 16) {
            return $address;
        }
        if (str_starts_with($bytes, str_repeat("\0", 10) . "\xff\xff")) {
            return (string) inet_ntop(substr($bytes, 12));
        }

        return inet_ntop(substr($bytes, 0, 8) . str_repeat("\0", 8)) . '/64';
    }
}
