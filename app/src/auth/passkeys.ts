import { desktop } from "../desktop";

/**
 * The browser's passkeys (WebAuthn), with options and answers as JSON, which the server's lbuchs/webauthn speaks. In
 * the desktop app, the page's origin sodeli://app isn't the server's domain, which passkeys belong to: there they
 * work through the system browser instead.
 */
export function passkeysSupported(): boolean {
  return (
    !isDesktopApp() &&
    typeof PublicKeyCredential !== "undefined" &&
    typeof PublicKeyCredential.parseCreationOptionsFromJSON === "function" &&
    typeof PublicKeyCredential.parseRequestOptionsFromJSON === "function"
  );
}

export function isDesktopApp(): boolean {
  return desktop !== undefined;
}

/** Makes a passkey with the server's options. Null when the person cancelled. */
export async function createPasskey(options: PublicKeyCredentialCreationOptionsJSON): Promise<unknown> {
  return toJson(
    await credentials(() =>
      navigator.credentials.create({ publicKey: PublicKeyCredential.parseCreationOptionsFromJSON(options) }),
    ),
  );
}

/** Signs the server's challenge with a passkey. Null when the person cancelled. */
export async function getPasskey(options: PublicKeyCredentialRequestOptionsJSON): Promise<unknown> {
  return toJson(
    await credentials(() =>
      navigator.credentials.get({ publicKey: PublicKeyCredential.parseRequestOptionsFromJSON(options) }),
    ),
  );
}

async function credentials(ask: () => Promise<Credential | null>): Promise<Credential | null> {
  try {
    return await ask();
  } catch (error) {
    // Cancelled, timed out, or no passkey chosen: nothing went wrong that needs saying.
    if (error instanceof DOMException && (error.name === "NotAllowedError" || error.name === "AbortError")) return null;
    throw error;
  }
}

function toJson(credential: Credential | null): unknown {
  return credential instanceof PublicKeyCredential ? credential.toJSON() : null;
}
