<?php

declare(strict_types=1);

namespace Sodeli\Http\Middleware;

use Psr\Http\Message\ResponseFactoryInterface;
use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Server\MiddlewareInterface;
use Psr\Http\Server\RequestHandlerInterface;
use Sodeli\Account\Limit;
use Sodeli\Account\Throttle;
use Sodeli\Config;
use Sodeli\Http\ClientAddress;

/**
 * For the nightly backup's WebDAV (Backup\BackupDav): 404 while config.php's backup.webdav sets no login, else Basic
 * Auth with its user name and password, or 401 with the challenge that makes a sync tool ask for them. Failures count
 * in Throttle by address, apart from logins' and CalDAV's: past MAX_FAILURES_PER_ADDRESS in 15 minutes, even the right
 * password is refused. OPTIONS needs no login.
 */
final readonly class BackupDavMiddleware implements MiddlewareInterface
{
    public const int MAX_FAILURES_PER_ADDRESS = 20;

    public function __construct(
        private Config $config,
        private Throttle $throttle,
        private ResponseFactoryInterface $responses,
    ) {}

    public function process(ServerRequestInterface $request, RequestHandlerInterface $handler): ResponseInterface
    {
        $login = $this->config->backupDav;
        if ($login === null) {
            return $this->responses->createResponse(404);
        }
        if ($request->getMethod() === 'OPTIONS') {
            return $handler->handle($request);
        }
        $credentials = self::credentials($request);
        if ($credentials !== null) {
            $attempt = $this->throttle->attempt([new Limit('backup-dav-address:' . ClientAddress::of($request), self::MAX_FAILURES_PER_ADDRESS)]);
            // Both compared, whatever the first says, so that the time taken tells nothing.
            $user = hash_equals($login->username, $credentials[0]);
            $password = hash_equals($login->password, $credentials[1]);
            if ($attempt !== null && $user && $password) {
                $attempt->succeeded();

                return $handler->handle($request);
            }
        }

        return $this->responses->createResponse(401)->withHeader('WWW-Authenticate', 'Basic realm="Sodeli backup", charset="UTF-8"');
    }

    /** @return array{string, string}|null the user name and the password of an Authorization: Basic header */
    private static function credentials(ServerRequestInterface $request): ?array
    {
        $header = $request->getHeaderLine('Authorization');
        if (!str_starts_with($header, 'Basic ')) {
            return null;
        }
        $decoded = base64_decode(trim(substr($header, 6)), true);
        if ($decoded === false || !str_contains($decoded, ':')) {
            return null;
        }
        [$user, $password] = explode(':', $decoded, 2);

        return [$user, $password];
    }
}
