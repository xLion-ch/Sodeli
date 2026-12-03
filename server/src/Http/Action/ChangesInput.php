<?php

declare(strict_types=1);

namespace Sodeli\Http\Action;

use Psr\Http\Message\ServerRequestInterface;
use Sodeli\Http\ClientError;
use Sodeli\Sync\Change;
use Sodeli\Sync\Changes;

/**
 * Pushed changes, {changes: [{id, record, type, set, hlc}]}, validated: for a device's push and an editable link's.
 * A stamp more than Change::MAX_AHEAD_MS past the server's time is 409 "stamp-ahead", with the server's time as
 * `now`, which the device stamps its changes again by.
 */
final class ChangesInput
{
    private const int MAX_CHANGE_BYTES = 256 * 1024;

    /**
     * The pushed changes, read from the raw body with JSON objects kept as objects, so that a value's {} stays {}.
     *
     * @return list<Change>
     */
    public static function read(ServerRequestInterface $request): array
    {
        try {
            $body = json_decode((string) $request->getBody(), false, 64, JSON_THROW_ON_ERROR);
        } catch (\JsonException) {
            throw new ClientError($request, 400, 'invalid-body');
        }
        $list = is_object($body) ? ($body->changes ?? null) : null;
        if (!is_array($list) || !array_is_list($list) || $list === [] || count($list) > Changes::PAGE) {
            throw new ClientError($request, 422, 'invalid', 'changes');
        }
        $now = (int) floor(microtime(true) * 1000);
        $changes = [];
        foreach ($list as $index => $item) {
            $change = self::change($request, $item) ?? throw new ClientError($request, 422, 'invalid', "changes.{$index}");
            if ((int) substr($change->hlc, 0, 15) > $now + Change::MAX_AHEAD_MS) {
                throw new ClientError($request, 409, 'stamp-ahead', "changes.{$index}", ['now' => $now]);
            }
            $changes[] = $change;
        }

        return $changes;
    }

    private static function change(ServerRequestInterface $request, mixed $item): ?Change
    {
        if (!is_object($item)) {
            return null;
        }
        $id = $item->id ?? null;
        $record = $item->record ?? null;
        $type = $item->type ?? null;
        $hlc = $item->hlc ?? null;
        $set = $item->set ?? null;
        if (!is_string($id) || preg_match(Change::ID, $id) !== 1
            || !is_string($record) || preg_match(Change::RECORD, $record) !== 1
            || !is_string($type) || preg_match(Change::TYPE, $type) !== 1
            || !is_string($hlc) || preg_match(Change::STAMP, $hlc) !== 1
            || !is_object($set)) {
            return null;
        }
        $fields = get_object_vars($set);
        if ($fields === [] || count($fields) > 100) {
            return null;
        }
        foreach (array_keys($fields) as $field) {
            if (preg_match(Change::FIELD, (string) $field) !== 1) {
                return null;
            }
        }
        if (strlen(json_encode($set, JSON_THROW_ON_ERROR | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE)) > self::MAX_CHANGE_BYTES) {
            throw new ClientError($request, 413, 'too-large');
        }

        /** @var array<string, mixed> $fields */
        return new Change($id, $record, $type, $fields, $hlc);
    }
}
