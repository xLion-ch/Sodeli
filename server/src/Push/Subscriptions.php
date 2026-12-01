<?php

declare(strict_types=1);

namespace Sodeli\Push;

/**
 * The devices' push subscriptions, one per device, which go with it. The server sends to an endpoint a browser gave it,
 * so it takes only those of the push services browsers use: never an address of its own network.
 */
final readonly class Subscriptions
{
    /** The push services' hosts: Chrome's and Edge's, Firefox's, Safari's, and Windows'. */
    private const array HOSTS = ['.googleapis.com', '.mozilla.com', '.push.apple.com', '.notify.windows.com'];

    public function __construct(private \PDO $pdo) {}

    /** Whether the server may send to an endpoint: https, on a push service's host, without a port or credentials. */
    public static function allowed(string $endpoint): bool
    {
        $parts = parse_url($endpoint);
        if (!is_array($parts) || ($parts['scheme'] ?? '') !== 'https' || isset($parts['port']) || isset($parts['user']) || isset($parts['pass'])) {
            return false;
        }
        $host = strtolower($parts['host'] ?? '');
        foreach (self::HOSTS as $suffix) {
            if (str_ends_with($host, $suffix)) {
                return true;
            }
        }

        return false;
    }

    /** Keeps the device's subscription, replacing the one it had. Keys in base64url. */
    public function save(int $deviceId, int $userId, string $endpoint, string $p256dh, string $auth): void
    {
        $this->pdo->prepare(
            'INSERT INTO push_subscriptions (device_id, user_id, endpoint, p256dh, auth, created_at) VALUES (?, ?, ?, ?, ?, UTC_TIMESTAMP())'
            . ' ON DUPLICATE KEY UPDATE user_id = VALUES(user_id), endpoint = VALUES(endpoint), p256dh = VALUES(p256dh), auth = VALUES(auth)',
        )->execute([$deviceId, $userId, $endpoint, $p256dh, $auth]);
    }

    public function delete(int $deviceId): void
    {
        $this->pdo->prepare('DELETE FROM push_subscriptions WHERE device_id = ?')->execute([$deviceId]);
    }

    /** @return list<Subscription> the subscriptions of the space's members' devices */
    public function ofSpace(string $spaceId): array
    {
        $statement = $this->pdo->prepare(
            'SELECT s.device_id, s.endpoint, s.p256dh, s.auth FROM push_subscriptions s'
            . ' JOIN space_members m ON m.user_id = s.user_id WHERE m.space_id = ? ORDER BY s.device_id',
        );
        $statement->execute([$spaceId]);
        $subscriptions = [];
        foreach ($statement->fetchAll() as $row) {
            assert(is_array($row) && is_numeric($row['device_id']) && is_string($row['endpoint']) && is_string($row['p256dh']) && is_string($row['auth']));
            $p256dh = Base64Url::decode($row['p256dh']);
            $auth = Base64Url::decode($row['auth']);
            if ($p256dh !== null && $auth !== null) {
                $subscriptions[] = new Subscription((int) $row['device_id'], $row['endpoint'], $p256dh, $auth);
            }
        }

        return $subscriptions;
    }
}
