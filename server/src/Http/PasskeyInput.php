<?php

declare(strict_types=1);

namespace Sodeli\Http;

/**
 * A passkey credential as the browser's PublicKeyCredential.toJSON() makes it: base64url strings, the response's
 * fields inside "response".
 */
final class PasskeyInput
{
    private const int MAX = 65_536;

    /** @return array{id: string, clientDataJSON: string, attestationObject: string} */
    public static function created(Input $input): array
    {
        $credential = $input->object('credential');
        $response = $credential->object('response');

        return [
            'id' => $credential->string('id', 1400),
            'clientDataJSON' => $response->string('clientDataJSON', self::MAX),
            'attestationObject' => $response->string('attestationObject', self::MAX),
        ];
    }

    /** @return array{id: string, clientDataJSON: string, authenticatorData: string, signature: string, userHandle: string|null} */
    public static function asserted(Input $input): array
    {
        $credential = $input->object('credential');
        $response = $credential->object('response');

        return [
            'id' => $credential->string('id', 1400),
            'clientDataJSON' => $response->string('clientDataJSON', self::MAX),
            'authenticatorData' => $response->string('authenticatorData', self::MAX),
            'signature' => $response->string('signature', self::MAX),
            'userHandle' => $response->nullableRaw('userHandle', 200),
        ];
    }
}
