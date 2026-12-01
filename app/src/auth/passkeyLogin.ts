import { api, type LoggedIn } from "../api/client";
import { thisDeviceName } from "./device";
import { getPasskey } from "./passkeys";

/**
 * Logs in with a passkey: on its own, or with a password's ticket as the login's second step. Null when the person
 * cancelled.
 */
export async function passkeyLogin(ticket?: string): Promise<LoggedIn | null> {
  const { challenge, options } = await api.passkeyLoginOptions(ticket);
  const credential = await getPasskey(options);
  if (!credential) return null;
  return api.passkeyLogin({ challenge, credential, deviceName: thisDeviceName(), ...(ticket ? { ticket } : {}) });
}

/**
 * In the browser, for the desktop app: a passkey login that answers a code for the app, bound to the app's challenge,
 * instead of logging this browser in. Null when the person cancelled.
 */
export async function passkeyHandoff(handoff: string): Promise<string | null> {
  const { challenge, options } = await api.passkeyLoginOptions();
  const credential = await getPasskey(options);
  if (!credential) return null;
  return (await api.passkeyHandoff({ challenge, credential, handoff })).code;
}
