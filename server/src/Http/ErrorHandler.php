<?php

declare(strict_types=1);

namespace Sodeli\Http;

use Slim\Exception\HttpException;

/**
 * Slim's error handler, logging only server errors: a 404 or 403 is an answer, not a fault.
 */
final class ErrorHandler extends \Slim\Handlers\ErrorHandler
{
    protected function writeToErrorLog(): void
    {
        if ($this->exception instanceof HttpException && $this->statusCode < 500) {
            return;
        }
        parent::writeToErrorLog();
    }
}
