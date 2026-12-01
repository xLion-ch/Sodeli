<?php

declare(strict_types=1);

namespace Sodeli\Http\Action;

use Psr\Http\Message\ResponseInterface;
use Psr\Http\Message\ServerRequestInterface;
use Sodeli\Http\ClientError;
use Sodeli\Http\Input;
use Sodeli\Http\Middleware\AuthenticateMiddleware;
use Sodeli\Push\Base64Url;
use Sodeli\Push\EcKeys;
use Sodeli\Push\Subscriptions;

/**
 * This device's push subscription, for tasks' reminders.
 *
 * PUT /api/push/subscription {endpoint, p256dh, auth}: keeps it, replacing the device's last one: the browser's
 * endpoint on a push service, its P-256 public key and its auth secret, in base64url. 422 "invalid" on the field at
 * fault, such as an endpoint that isn't a known push service's.
 * DELETE /api/push/subscription: no more reminders on this device.
 */
final readonly class PushSubscriptionAction
{
    public function __construct(private Subscriptions $subscriptions) {}

    public function __invoke(ServerRequestInterface $request, ResponseInterface $response): ResponseInterface
    {
        $deviceId = AuthenticateMiddleware::deviceId($request);
        if ($request->getMethod() === 'DELETE') {
            $this->subscriptions->delete($deviceId);

            return $response->withStatus(204);
        }
        $input = Input::of($request);
        $endpoint = $input->string('endpoint', 1000);
        if (!Subscriptions::allowed($endpoint)) {
            throw new ClientError($request, 422, 'invalid', 'endpoint');
        }
        $p256dh = $input->string('p256dh', 100);
        $key = Base64Url::decode($p256dh);
        if ($key === null || EcKeys::publicKey($key) === null) {
            throw new ClientError($request, 422, 'invalid', 'p256dh');
        }
        $auth = $input->string('auth', 50);
        if (strlen(Base64Url::decode($auth) ?? '') !== 16) {
            throw new ClientError($request, 422, 'invalid', 'auth');
        }
        $this->subscriptions->save($deviceId, AuthenticateMiddleware::user($request)->id, $endpoint, $p256dh, $auth);

        return $response->withStatus(204);
    }
}
