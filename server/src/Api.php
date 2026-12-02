<?php

declare(strict_types=1);

namespace Sodeli;

/**
 * Which API the server offers, beside its version, in /api/health: a number that goes up when an app needs something
 * new of the server. Servers update when their admins choose, the desktop app within hours of a release, so an app may
 * meet an older server; it tells its user then (app/src/api/compatibility.ts). The API only ever adds, so an older
 * app works with a newer server.
 */
final class Api
{
    public const int LEVEL = 2;
}
