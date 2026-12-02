<?php

declare(strict_types=1);

namespace Sodeli\Http;

use Psr\Http\Message\ServerRequestInterface;
use Sodeli\Install\InstallCode;

/**
 * Lets through only a request whose "code" is the install code (InstallCode): 403 "wrong-install-code" for another,
 * 429 "too-many-attempts" once its address got it wrong too often.
 */
final readonly class InstallGate
{
    public function __construct(private InstallCode $code) {}

    public function require(ServerRequestInterface $request, Input $input): void
    {
        $result = $this->code->check($input->string('code', 200), ClientAddress::of($request));
        if ($result === 'blocked') {
            throw new ClientError($request, 429, 'too-many-attempts');
        }
        if ($result === 'wrong') {
            throw new ClientError($request, 403, 'wrong-install-code', 'code');
        }
    }
}
