import type { Health } from "./client";

/**
 * The lowest API (server/src/Api.php's LEVEL) this app needs of its server. Servers update when their admins choose,
 * the desktop app within hours of a release, so the app may meet an older server: raise this when the app starts to
 * rely on something a server offers only from some level on, and the app tells its user (ServerNotices). Servers from
 * before the level was told answer none: 0.
 */
export const MIN_SERVER_API = 0;

/** Whether the server is older than this app needs. */
export function isServerTooOld(health: Pick<Health, "api">, min: number = MIN_SERVER_API): boolean {
  return (health.api ?? 0) < min;
}
