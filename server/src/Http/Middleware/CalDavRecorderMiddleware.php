<?php

declare(strict_types=1);

namespace Sodeli\Http\Middleware;

use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Psr\Http\Server\MiddlewareInterface;
use Psr\Http\Server\RequestHandlerInterface;
use Sodeli\CalDav\Recorder;

/** Records CalDAV's requests and answers, logins refused included, while config.php's caldav.record is on. */
final readonly class CalDavRecorderMiddleware implements MiddlewareInterface
{
    public function __construct(private Recorder $recorder) {}

    public function process(ServerRequestInterface $request, RequestHandlerInterface $handler): ResponseInterface
    {
        $response = $handler->handle($request);
        $this->recorder->record($request, $response);

        return $response;
    }
}
