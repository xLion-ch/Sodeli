import { getSession, setSession } from "../auth/session";
import { openFile } from "../crypto/files";
import { getKeys } from "../crypto/keyring";

/**
 * The server's API, always at /api on the page's own origin: the server's on the web, Vite's proxy in development,
 * and the desktop app's sodeli://app/api, which electron/protocol.ts forwards. Every call goes through here, and
 * carries the device's token once there is one.
 */

/** The server answered, but not with success. `code` and `field` come from the server's ClientError. */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string | null;
  readonly field: string | null;
  /** The server's time, where its answer says it, as for 409 "stamp-ahead". */
  readonly now: number | null;

  constructor(status: number, code: string | null = null, field: string | null = null, now: number | null = null) {
    super(`API answered ${status}${code ? ` (${code})` : ""}`);
    this.status = status;
    this.code = code;
    this.field = field;
    this.now = now;
  }
}

/** The server couldn't be reached at all. */
export class OfflineError extends Error {}

async function request<T>(
  method: string,
  path: string,
  body?: unknown,
  signal?: AbortSignal,
  headers: Record<string, string> = {},
): Promise<T> {
  const response = await send(
    method,
    path,
    body === undefined
      ? { headers, signal }
      : { headers: { ...headers, "Content-Type": "application/json" }, body: JSON.stringify(body), signal },
  );
  return response.status === 204 ? (undefined as T) : ((await response.json()) as T);
}

/** Sends a request with the device's token, and answers the server's response if it succeeded. */
async function send(
  method: string,
  path: string,
  { headers = {}, body, signal }: { headers?: Record<string, string>; body?: BodyInit; signal?: AbortSignal },
): Promise<Response> {
  const all: Record<string, string> = { Accept: "application/json", ...headers };
  const token = getSession()?.token;
  if (token) all.Authorization = `Bearer ${token}`;

  let response: Response;
  try {
    response = await fetch(`/api/${path}`, { method, headers: all, body, signal });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new OfflineError(String(error));
  }
  if (!response.ok) {
    // The device was logged out or revoked elsewhere: this device is logged out too.
    if (response.status === 401 && token && getSession()?.token === token) setSession(null);
    const json = (await response.json().catch(() => null)) as {
      error?: unknown;
      field?: unknown;
      now?: unknown;
    } | null;
    throw new ApiError(
      response.status,
      typeof json?.error === "string" ? json.error : null,
      typeof json?.field === "string" ? json.field : null,
      typeof json?.now === "number" ? json.now : null,
    );
  }
  return response;
}

/**
 * A file's contents as the server has them, with its type and name, which the server names apart (FileAction.php).
 * One of an encrypted space is opened with this device's keys (crypto/files.ts).
 */
async function downloadFile(space: string, id: string): Promise<{ blob: Blob; type: string; name: string }> {
  return openFile(getKeys(), space, id, await download(filePath(space, id)));
}

async function download(
  path: string,
  headers: Record<string, string> = {},
): Promise<{ blob: Blob; type: string; name: string }> {
  const response = await send("GET", path, { headers: { ...headers, Accept: "*/*" } });
  const type = response.headers.get("X-File-Type") || "application/octet-stream";
  let name = "file";
  try {
    name = decodeURIComponent(response.headers.get("X-File-Name") ?? "") || name;
  } catch {
    // Not percent-encoded as it should be: the default.
  }
  return { blob: await response.blob(), type, name };
}

/** A link as the app opens it: its token, and the unlock its password gave, where it asks for one (SharedScreen). */
export interface LinkKey {
  token: string;
  unlock: string | null;
}

function linkPath(link: LinkKey, rest = ""): string {
  return `shared/${encodeURIComponent(link.token)}${rest}`;
}

/** The unlock goes in a header, never into the address, where it would end up in logs (LinkAccess.php). */
function linkHeaders(link: LinkKey): Record<string, string> {
  return link.unlock ? { "X-Link-Unlock": link.unlock } : {};
}

function filePath(space: string, id: string): string {
  return `spaces/${encodeURIComponent(space)}/files/${encodeURIComponent(id)}`;
}

export interface Health {
  status: "ok";
  version: string;
  /** Which API the server offers (Api::LEVEL); missing on servers from before it was told. */
  api?: number;
}

export interface User {
  id: number;
  email: string;
  name: string;
  isAdmin: boolean;
  /** Whether a login needs a second factor. */
  twoFactor: boolean;
  /** The account's encryption; missing on servers from before it. */
  encryption?: EncryptionState;
}

/** An account's encryption, as the server keeps it: never the key, only the salt its keys are derived with and the check. */
export interface EncryptionState {
  state: "off" | "enabling" | "on" | "disabling";
  salt: string | null;
  check: string | null;
}

/** Whether the server still needs its admin, and whether it's configured: without config.php, it's the installer. */
export interface SetupStatus {
  needed: boolean;
  configured: boolean;
  /** Whether it emails codes for forgotten passwords; missing on servers from before. */
  resetByEmail?: boolean;
}

/** One check of what the webspace offers (Install\Requirements): an id the app names, how it went, what was found. */
export interface Requirement {
  id: string;
  level: "ok" | "warning" | "error";
  value: string;
}

export interface DatabaseInput {
  host: string;
  port: number;
  name: string;
  user: string;
  password: string;
}

export interface MailInput {
  from: string;
  fromName: string;
  host: string;
  port: number;
  encryption: "tls" | "ssl" | "";
  username: string;
  password: string;
}

export type UpdatePolicy = "off" | "notify" | "automatic";

/** What the admin's settings show of the server (GET /api/admin/server, Update\ServerStatus). */
export interface ServerStatus {
  version: string;
  /** Why it can't update itself: "dev", "curl", "zip", "sodium", "not-writable"; null when it can. */
  obstacle: string | null;
  policy: UpdatePolicy;
  available: { version: string; notes: string; sameMajor: boolean; problems: string[] } | null;
  lastCheck: { at: string | null; error: string | null };
  /** The update under way, or the last that failed. */
  state: { step: string; version: string; error: string | null } | null;
  previous: string | null;
  /** A newer version uploaded by FTP into versions/. */
  uploaded: string | null;
  cron: { configured: boolean; lastRunAt: string | null; tokenInAddressAt?: string | null };
  log: { at: string; level: "info" | "error"; event: string; version: string; detail: string }[];
  requirements: Requirement[];
}

/** A calendar password (CalDAV alone), as listed: the password itself is shown only as it's made. */
export interface CalendarPassword {
  id: number;
  name: string;
  createdAt: string;
  lastSeenAt: string;
}

export interface Device {
  id: number;
  name: string;
  createdAt: string;
  lastSeenAt: string;
  /** This device. */
  current: boolean;
}

export interface Invitation {
  id: number;
  note: string | null;
  createdAt: string;
  expiresAt: string;
}

export interface Space {
  id: string;
  role: "owner" | "editor" | "reader";
  /** The account's own space, which came with it. */
  personal: boolean;
  /** Whether its content is sealed with its owner's key; missing on servers from before it. */
  encrypted?: boolean;
}

export type Role = Space["role"];

/** One of the server's accounts, whom a space can be shared with (GET /api/users). */
export interface ServerUser {
  id: number;
  name: string;
  email: string;
}

/** A space's member, with their role in it. */
export interface Member extends ServerUser {
  role: Role;
}

/** A page's link, as the server lists it: its URL only shows as it's made. */
export interface ShareLink {
  id: number;
  createdAt: string;
  createdBy: string | null;
  /** Whether whoever has it edits the pages too, not only sees them. */
  editable: boolean;
  /** When it ends, ISO 8601, or null for never; missing below API level 3 (LINK_OPTIONS_API). */
  expiresAt?: string | null;
  /** Whether it asks for a password first; missing below API level 3. */
  protected?: boolean;
}

/** The API level (Api::LEVEL) from which links end at a time and ask for a password, and can be changed. */
export const LINK_OPTIONS_API = 3;

/** The shortest password a link takes (ShareLinksAction::MIN_PASSWORD). */
export const LINK_PASSWORD_MIN = 8;

/** A link's end and password as they're set: an end in milliseconds since 1970, or null for never; a password, or null for none. */
export interface LinkOptions {
  expiresAt?: number | null;
  password?: string | null;
}

/** What a link shows: a page and its subpages, as records of its space (GET /api/shared/{token}). */
export interface Shared {
  space: string;
  page: string;
  records: { id: string; type: string; fields: Record<string, unknown>; stamps: Record<string, string> }[];
  editable: boolean;
}

/** A page's version with its snapshot, as a backup has it (GET /api/spaces/{space}/versions?all=1). */
export interface BackupVersion extends WireVersion {
  page: string;
  snapshot: unknown;
}

/** A row of one of the server's tables, as its backup has it: strings and nulls. */
export type BackupRow = Record<string, string | null>;

/** A change as the sync API takes and answers it, in a space (store/merge.ts). */
export interface WireChange {
  id: string;
  record: string;
  type: string;
  set: Record<string, unknown>;
  hlc: string;
}

/** A page's version as the API lists it: when, by whom and on which device, without its snapshot. */
export interface WireVersion {
  id: string;
  madeAt: number;
  author: string | null;
  device: string | null;
}

/** A file in the trash, as the server lists it (GET /api/files/trash). */
export interface TrashedFile {
  space: string;
  id: string;
  name: string;
  type: string;
  size: number;
  trashedAt: string;
  deletesAt: string;
  /** The record that last held it, a block or a page (a row's cell, or a cover from before), if the server's log knows it. */
  record: string | null;
  recordType: string | null;
}

export interface LoggedIn {
  token: string;
  user: User;
}

/** A login's answer: logged in, or a ticket for the second factor's step. */
export type LoginStep = LoggedIn | { twoFactor: true; ticket: string };

export interface TwoFactorStatus {
  enabled: boolean;
  recoveryCodesLeft: number;
}

export interface Passkey {
  id: number;
  name: string;
  createdAt: string;
  lastUsedAt: string | null;
}

export const api = {
  health: (signal?: AbortSignal) => request<Health>("GET", "health", undefined, signal),
  setupStatus: (signal?: AbortSignal) => request<SetupStatus>("GET", "setup", undefined, signal),
  setup: (input: { code: string; email: string; name: string; password: string; deviceName: string }) =>
    request<LoggedIn>("POST", "setup", input),
  login: (input: { email: string; password: string; deviceName: string }) =>
    request<LoginStep>("POST", "auth/login", input),
  loginCode: (input: { ticket: string; code: string; deviceName: string }) =>
    request<LoggedIn>("POST", "auth/login/code", input),
  twoFactor: (signal?: AbortSignal) => request<TwoFactorStatus>("GET", "auth/two-factor", undefined, signal),
  twoFactorSetup: (password: string) =>
    request<{ secret: string; uri: string }>("POST", "auth/two-factor/setup", { password }),
  twoFactorEnable: (code: string) => request<{ recoveryCodes: string[] }>("POST", "auth/two-factor/enable", { code }),
  twoFactorDisable: (password: string) => request<void>("POST", "auth/two-factor/disable", { password }),
  passkeys: (signal?: AbortSignal) => request<{ passkeys: Passkey[] }>("GET", "passkeys", undefined, signal),
  passkeyOptions: (password: string) =>
    request<{ challenge: string; options: PublicKeyCredentialCreationOptionsJSON }>("POST", "passkeys/options", {
      password,
    }),
  addPasskey: (input: { challenge: string; name: string; credential: unknown }) =>
    request<{ id: number }>("POST", "passkeys", input),
  deletePasskey: (id: number) => request<void>("DELETE", `passkeys/${id}`),
  passkeyLoginOptions: (ticket?: string) =>
    request<{ challenge: string; options: PublicKeyCredentialRequestOptionsJSON }>(
      "POST",
      "auth/passkey/options",
      ticket ? { ticket } : {},
    ),
  passkeyLogin: (input: { challenge: string; credential: unknown; deviceName: string; ticket?: string }) =>
    request<LoggedIn>("POST", "auth/passkey", input),
  passkeyHandoff: (input: { challenge: string; credential: unknown; handoff: string }) =>
    request<{ code: string }>("POST", "auth/passkey", input),
  handoff: (input: { code: string; verifier: string; deviceName: string }) =>
    request<LoggedIn>("POST", "auth/handoff", input),
  recoveryCodes: (password: string) =>
    request<{ recoveryCodes: string[] }>("POST", "auth/two-factor/recovery-codes", { password }),
  logout: () => request<void>("POST", "auth/logout"),
  changePassword: (password: string, newPassword: string) =>
    request<void>("POST", "auth/password", { password, newPassword }),
  me: (signal?: AbortSignal) => request<{ user: User }>("GET", "auth/me", undefined, signal),
  devices: (signal?: AbortSignal) => request<{ devices: Device[] }>("GET", "devices", undefined, signal),
  deleteDevice: (id: number) => request<void>("DELETE", `devices/${id}`),
  calendarPasswords: (signal?: AbortSignal) =>
    request<{ passwords: CalendarPassword[] }>("GET", "calendar-passwords", undefined, signal),
  createCalendarPassword: (name: string, password: string) =>
    request<{ id: number; name: string; password: string }>("POST", "calendar-passwords", { name, password }),
  deleteCalendarPassword: (id: number) => request<void>("DELETE", `calendar-passwords/${id}`),
  config: () => request<unknown>("GET", "config"),
  subscribePush: (subscription: { endpoint: string; p256dh: string; auth: string }) =>
    request<void>("PUT", "push/subscription", subscription),
  unsubscribePush: () => request<void>("DELETE", "push/subscription"),
  spaces: (signal?: AbortSignal) =>
    request<{ spaces: Space[]; encryption?: EncryptionState }>("GET", "spaces", undefined, signal),
  encryption: (signal?: AbortSignal) => request<EncryptionState>("GET", "encryption", undefined, signal),
  startEncryption: (salt: string, check: string) =>
    request<EncryptionState>("POST", "encryption/start", { salt, check }),
  resetEncryption: (salt: string, check: string) =>
    request<EncryptionState>("POST", "encryption/reset", { salt, check }),
  disableEncryption: () => request<EncryptionState>("POST", "encryption/disable"),
  finishEncryption: () => request<EncryptionState>("POST", "encryption/finish"),
  markSpace: (space: string, encrypted: boolean) =>
    request<{ encrypted: boolean }>("PUT", `spaces/${encodeURIComponent(space)}/encryption`, { encrypted }),
  compactSpace: (space: string) => request<{ cursor: number }>("POST", `spaces/${encodeURIComponent(space)}/compact`),
  /**
   * The pages of a space that have a link. A server below API level 2 doesn't know (404): none, as the app took them
   * before.
   */
  linkedPages: async (space: string): Promise<string[]> => {
    try {
      return (await request<{ pages: string[] }>("GET", `spaces/${encodeURIComponent(space)}/linked-pages`)).pages;
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) return [];
      throw error;
    }
  },
  confirmPassword: (password: string) => request<void>("POST", "auth/confirm", { password }),
  confirmOptions: () =>
    request<{ challenge: string; options: PublicKeyCredentialRequestOptionsJSON }>("POST", "auth/confirm/options"),
  confirmPasskey: (input: { challenge: string; credential: unknown }) => request<void>("POST", "auth/confirm", input),
  users: (signal?: AbortSignal) => request<{ users: ServerUser[] }>("GET", "users", undefined, signal),
  members: (space: string, signal?: AbortSignal) =>
    request<{ members: Member[] }>("GET", `spaces/${encodeURIComponent(space)}/members`, undefined, signal),
  share: (space: string, user: number, role: Role) =>
    request<void>("POST", `spaces/${encodeURIComponent(space)}/members`, { user, role }),
  setRole: (space: string, user: number, role: Role) =>
    request<void>("PUT", `spaces/${encodeURIComponent(space)}/members/${user}`, { role }),
  removeMember: (space: string, user: number) =>
    request<void>("DELETE", `spaces/${encodeURIComponent(space)}/members/${user}`),
  pushChanges: (space: string, changes: WireChange[]) =>
    request<{ stored: number; now: number }>("POST", `spaces/${encodeURIComponent(space)}/changes`, { changes }),
  pullChanges: (space: string, after: number) =>
    request<{ changes: WireChange[]; cursor: number; more: boolean; now: number; reset?: boolean }>(
      "GET",
      `spaces/${encodeURIComponent(space)}/changes?after=${after}`,
    ),
  records: (space: string, after: string | null) =>
    request<{
      records: { id: string; type: string; fields: Record<string, unknown>; stamps: Record<string, string> }[];
      next: string | null;
      cursor?: number;
      now: number;
    }>(
      "GET",
      `spaces/${encodeURIComponent(space)}/records${after === null ? "" : `?after=${encodeURIComponent(after)}`}`,
    ),
  uploadFile: (space: string, id: string, file: { name: string; type: string; blob: Blob }, replace = false) =>
    send("PUT", filePath(space, id), {
      headers: {
        "Content-Type": file.type,
        "X-File-Name": encodeURIComponent(file.name),
        ...(replace ? { "X-Replace": "1" } : {}),
      },
      body: file.blob,
    }).then((response) => response.json() as Promise<{ stored: boolean }>),
  /** The space's files on the server, as stored (sealed ones sealed), by id. */
  spaceFiles: (space: string, after: string | null) =>
    request<{ files: { id: string; name: string; type: string; size: number }[]; next: string | null }>(
      "GET",
      `spaces/${encodeURIComponent(space)}/files${after === null ? "" : `?after=${encodeURIComponent(after)}`}`,
    ),
  /** A file as the server stores it, not opened: a rewrite opens it itself. */
  downloadStoredFile: (space: string, id: string) => download(filePath(space, id)),
  downloadFile,
  fileTrash: (signal?: AbortSignal) => request<{ files: TrashedFile[] }>("GET", "files/trash", undefined, signal),
  deleteFile: (space: string, id: string) => request<void>("DELETE", filePath(space, id)),
  pushVersions: (
    space: string,
    versions: { id: string; page: string; madeAt: number; snapshot: unknown }[],
    replace = false,
  ) =>
    request<{ stored: number }>("POST", `spaces/${encodeURIComponent(space)}/versions`, {
      versions,
      ...(replace ? { replace } : {}),
    }),
  pageVersions: (space: string, page: string, signal?: AbortSignal) =>
    request<{ versions: WireVersion[] }>(
      "GET",
      `spaces/${encodeURIComponent(space)}/versions?page=${encodeURIComponent(page)}`,
      undefined,
      signal,
    ),
  version: (space: string, id: string, signal?: AbortSignal) =>
    request<WireVersion & { page: string; snapshot: unknown }>(
      "GET",
      `spaces/${encodeURIComponent(space)}/versions/${encodeURIComponent(id)}`,
      undefined,
      signal,
    ),
  links: (space: string, page: string, signal?: AbortSignal) =>
    request<{ links: ShareLink[] }>(
      "GET",
      `spaces/${encodeURIComponent(space)}/links?page=${encodeURIComponent(page)}`,
      undefined,
      signal,
    ),
  /** A new link; `options` only from LINK_OPTIONS_API on, since older servers would make it without them. */
  createLink: (space: string, page: string, editable = false, options: LinkOptions = {}) =>
    request<{ id: number; url: string }>("POST", `spaces/${encodeURIComponent(space)}/links`, {
      page,
      editable,
      ...options,
    }),
  /** Changes what `changes` names of a link, from LINK_OPTIONS_API on. A new password, or none, ends every unlock. */
  updateLink: (space: string, id: number, changes: LinkOptions) =>
    request<void>("PUT", `spaces/${encodeURIComponent(space)}/links/${id}`, changes),
  deleteLink: (space: string, id: number) => request<void>("DELETE", `spaces/${encodeURIComponent(space)}/links/${id}`),
  shared: (link: LinkKey, signal?: AbortSignal) =>
    request<Shared>("GET", linkPath(link), undefined, signal, linkHeaders(link)),
  /** A link's password: an unlock for 30 days, or until the link ends (403 "wrong-password" for another). */
  unlockShared: (token: string, password: string) =>
    request<{ unlock: string; expiresAt: string }>("POST", linkPath({ token, unlock: null }, "/unlock"), { password }),
  sharedFile: (link: LinkKey, id: string) =>
    download(linkPath(link, `/files/${encodeURIComponent(id)}`), linkHeaders(link)),
  sharedRecords: (link: LinkKey) =>
    request<{
      records: { id: string; type: string; fields: Record<string, unknown>; stamps: Record<string, string> }[];
      next: string | null;
      cursor?: number;
      now: number;
    }>("GET", linkPath(link, "/records"), undefined, undefined, linkHeaders(link)),
  sharedChanges: (link: LinkKey, after: number) =>
    request<{ changes: WireChange[]; cursor: number; more: boolean; now: number; reset?: boolean }>(
      "GET",
      linkPath(link, `/changes?after=${after}`),
      undefined,
      undefined,
      linkHeaders(link),
    ),
  pushShared: (link: LinkKey, changes: WireChange[]) =>
    request<{ stored: number; now: number }>(
      "POST",
      linkPath(link, "/changes"),
      { changes },
      undefined,
      linkHeaders(link),
    ),
  allVersions: (space: string, after: string | null) =>
    request<{ versions: BackupVersion[]; next: string | null }>(
      "GET",
      `spaces/${encodeURIComponent(space)}/versions?all=1${after === null ? "" : `&after=${encodeURIComponent(after)}`}`,
    ),
  serverBackup: () => request<{ migrations: string[]; tables: string[] }>("GET", "admin/backup"),
  serverBackupRows: (table: string, after: string[] | null) =>
    request<{ rows: BackupRow[]; next: string[] | null }>(
      "GET",
      `admin/backup/tables/${encodeURIComponent(table)}${after === null ? "" : `?after=${encodeURIComponent(JSON.stringify(after))}`}`,
    ),
  serverBackupFile: (space: string, id: string) =>
    download(`admin/backup/files/${encodeURIComponent(space)}/${encodeURIComponent(id)}`),
  installCode: (code: string) => request<void>("POST", "setup/code", { code }),
  installCheck: (code: string) =>
    request<{ checks: Requirement[]; probe: { path: string; contents: string } }>("POST", "setup/check", { code }),
  installDatabase: (code: string, database: DatabaseInput) =>
    request<{ ok: true; state: "empty" | "sodeli"; version: string } | { ok: false; error: string; detail: string }>(
      "POST",
      "setup/database",
      { code, database },
    ),
  installMail: (code: string, mail: MailInput, to: string) =>
    request<{ ok: true } | { ok: false; detail: string }>("POST", "setup/mail", { code, mail, to }),
  installConfig: (input: {
    code: string;
    database: DatabaseInput;
    mail: MailInput | null;
    cronToken: string;
    updates: UpdatePolicy;
  }) => request<{ written: true } | { written: false; config: string }>("POST", "setup/config", input),
  server: (signal?: AbortSignal) => request<ServerStatus>("GET", "admin/server", undefined, signal),
  update: (action: "check" | "start" | "step" | "rollback") => request<ServerStatus>("POST", `admin/update/${action}`),
  updateFromFolder: (version: string) => request<ServerStatus>("POST", "admin/update/folder", { version }),
  updatePolicy: (policy: UpdatePolicy) => request<ServerStatus>("PUT", "admin/update/setting", { policy }),
  restoreBegin: (code: string, migrations: string[]) =>
    request<{ token: string }>("POST", "setup/restore", { code, migrations }),
  restoreRows: (token: string, table: string, rows: BackupRow[]) =>
    request<void>("POST", "setup/restore/rows", { table, rows }, undefined, { "X-Restore-Token": token }),
  restoreFile: (token: string, space: string, id: string, data: Uint8Array<ArrayBuffer>) =>
    send("PUT", `setup/restore/files/${encodeURIComponent(space)}/${encodeURIComponent(id)}`, {
      headers: { "X-Restore-Token": token, "Content-Type": "application/octet-stream" },
      body: data,
    }).then(() => undefined),
  restoreFinish: (token: string) =>
    request<void>("POST", "setup/restore/finish", undefined, undefined, { "X-Restore-Token": token }),
  invitations: (signal?: AbortSignal) =>
    request<{ invitations: Invitation[] }>("GET", "invitations", undefined, signal),
  createInvitation: (note: string, email = "") =>
    request<{ id: number; url: string; emailed: boolean }>("POST", "invitations", { note, email }),
  deleteInvitation: (id: number) => request<void>("DELETE", `invitations/${id}`),
  resetStatus: (token: string, signal?: AbortSignal) =>
    request<{ name: string; email: string }>("GET", `reset/${encodeURIComponent(token)}`, undefined, signal),
  resetWithLink: (token: string, password: string) =>
    request<void>("POST", `reset/${encodeURIComponent(token)}`, { password }),
  requestResetCode: (email: string) => request<void>("POST", "auth/reset", { email }),
  resetWithCode: (input: { email: string; code: string; password: string }) =>
    request<void>("POST", "auth/reset/code", input),
  resetLink: (userId: number) =>
    request<{ url: string; expiresAt: string }>("POST", `admin/users/${userId}/reset-link`),
  removeUser: (userId: number) => request<void>("DELETE", `admin/users/${userId}`),
  /**
   * An invitation: who made it, the address it was emailed to, which alone may join with it, and whether the address
   * must be confirmed by a code (joinCode()). Servers from before name neither.
   */
  joinStatus: (token: string, signal?: AbortSignal) =>
    request<{ invitedBy: string; email?: string | null; confirm?: boolean }>(
      "GET",
      `join/${encodeURIComponent(token)}`,
      undefined,
      signal,
    ),
  /** Emails a code to the address the invitation's account is to have, which join() then takes. */
  joinCode: (token: string, email: string) =>
    request<void>("POST", `join/${encodeURIComponent(token)}/code`, { email }),
  join: (token: string, input: { email: string; name: string; password: string; deviceName: string; code?: string }) =>
    request<LoggedIn>("POST", `join/${encodeURIComponent(token)}`, input),
};
