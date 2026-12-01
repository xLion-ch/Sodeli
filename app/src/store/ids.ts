/**
 * Ids made on the device, for records, changes and spaces, so that nothing waits for the server to number it: 16
 * random bytes as base64url, 22 characters. crypto.getRandomValues works outside secure contexts too.
 */
export const ID = /^[A-Za-z0-9_-]{22}$/;

export function newId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}
