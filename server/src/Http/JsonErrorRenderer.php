<?php

declare(strict_types=1);

namespace Sodeli\Http;

use Slim\Error\Renderers\JsonErrorRenderer as SlimJsonErrorRenderer;

/**
 * Slim's JSON errors, {"message": …}, plus a ClientError's "error" and "field".
 */
final class JsonErrorRenderer extends SlimJsonErrorRenderer
{
    public function __invoke(\Throwable $exception, bool $displayErrorDetails): string
    {
        $json = parent::__invoke($exception, $displayErrorDetails);
        if (!$exception instanceof ClientError) {
            return $json;
        }
        $error = json_decode($json, true);
        if (!is_array($error)) {
            return $json;
        }
        $error = [...$error, ...$exception->extra];
        $error['error'] = $exception->error;
        if ($exception->field !== null) {
            $error['field'] = $exception->field;
        }

        return (string) json_encode($error, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
    }
}
