<?php

declare(strict_types=1);

namespace Sodeli\Http;

use Psr\Http\Message\ServerRequestInterface;
use Slim\Exception\HttpException;

/**
 * A 4xx answer the app acts on: {"message": …, "error": "<code>"}, plus "field" when one input is at fault. The code
 * is stable, for the app to show its own text; the message is for people reading the API.
 */
final class ClientError extends HttpException
{
    public function __construct(
        ServerRequestInterface $request,
        int $status,
        public readonly string $error,
        public readonly ?string $field = null,
        /** @var array<string, mixed> more of the answer's JSON, beside "error" and "field" */
        public readonly array $extra = [],
    ) {
        parent::__construct($request, $error, $status);
        $this->title = $field === null ? $error : "{$error}: {$field}";
        $this->description = $this->title;
    }
}
