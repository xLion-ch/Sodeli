import { app } from "electron";
import fs from "node:fs";
import path from "node:path";
import { parsePlacement, type Placement } from "./placement.js";
import { isSafeServerUrl, parseServerUrl } from "./server-url.js";

/** The server in development: composer serve in server/. */
const DEV_SERVER_URL = "http://localhost:8080";

let cached: string | null | undefined;

function settingsFile(): string {
  return path.join(app.getPath("userData"), "settings.json");
}

/**
 * The server the user chose, whose API the app forwards to: userData/settings.json's serverUrl, as an origin such
 * as "https://sodeli.example.ch". Null until the user chose one on the login screen, and for one by plain http
 * beyond the local network, which earlier versions took: the login screen asks again.
 */
export function configuredServerUrl(): string | null {
  if (cached === undefined) {
    const url = parseServerUrl(readJson(settingsFile())?.serverUrl);
    cached = url !== null && isSafeServerUrl(url) ? url : null;
  }
  return cached;
}

/**
 * The server the login screen suggests before the user chose one: in development composer serve's. A packaged app
 * suggests none: every admin runs their own server.
 */
export function suggestedServerUrl(): string | null {
  return app.isPackaged ? null : DEV_SERVER_URL;
}

export function saveServerUrl(url: string): void {
  write("serverUrl", url);
  cached = url;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- checked field by field by its callers
function readJson(file: string): any {
  try {
    const value = JSON.parse(fs.readFileSync(file, "utf8"));
    return typeof value === "object" && value !== null ? value : null;
  } catch {
    return null;
  }
}

/** Whether the app checks for updates by itself: userData/settings.json's automaticUpdates, on unless it's false. */
export function automaticUpdates(): boolean {
  return readJson(settingsFile())?.automaticUpdates !== false;
}

export function saveAutomaticUpdates(automatic: boolean): void {
  write("automaticUpdates", automatic);
}

/** Where the window was last: userData/settings.json's window, or null. */
export function windowPlacement(): Placement | null {
  return parsePlacement(readJson(settingsFile())?.window);
}

export function saveWindowPlacement({ bounds, maximized }: Placement): void {
  write("window", { ...bounds, maximized });
}

function write(key: string, value: unknown): void {
  const settings = readJson(settingsFile()) ?? {};
  settings[key] = value;
  fs.mkdirSync(path.dirname(settingsFile()), { recursive: true });
  fs.writeFileSync(settingsFile(), `${JSON.stringify(settings, null, 2)}\n`);
}
