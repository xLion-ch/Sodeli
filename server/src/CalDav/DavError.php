<?php

declare(strict_types=1);

namespace Sodeli\CalDav;

/** A CalDAV request refused, with its status: 400, 403, 404, 412 or 415. */
final class DavError extends \RuntimeException
{
    public function __construct(public readonly int $status, string $reason)
    {
        parent::__construct($reason);
    }
}
