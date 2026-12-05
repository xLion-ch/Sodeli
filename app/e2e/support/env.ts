import fs from "node:fs";
import path from "node:path";

/**
 * Where the end-to-end tests run: a PHP server of their own on this port, with a config.php of their own (through
 * SODELI_CONFIG), against the test database: compose.yaml's sodeli_test, or CI's MySQL service. Never sodeli.
 */
export const PORT = 8181;
export const BASE_URL = `http://localhost:${PORT}`;
/** The install code, which reset-database.php puts where the server keeps it, server/var/install-code-…. */
export const INSTALL_CODE = "the-install-code-of-the-end-to-end-tests";

export const APP_DIR = path.resolve(import.meta.dirname, "../..");
export const SERVER_DIR = path.resolve(APP_DIR, "../server");
export const TMP_DIR = path.join(APP_DIR, "e2e/.tmp");
export const SERVER_CONFIG = path.join(TMP_DIR, "config.php");

/** The test server's limits on files, small enough to reach (web/files.spec.ts). */
export const FILES = { max_file_mb: 1, max_account_mb: 1 };

/**
 * The test server's emails: on, but to an SMTP port where nothing listens, so that none ever leaves and every one
 * fails at once (web/mail.spec.ts).
 */
export const MAIL = { from: "sodeli@example.com", smtp: { host: "127.0.0.1", port: 9, encryption: "" } };

/** The login of the test server's WebDAV of its nightly backup (web/backup.spec.ts). */
export const BACKUP_DAV = { username: "nas", password: "the webdav password of the end-to-end tests" };

/** The test database: SODELI_E2E_DB_* or compose.yaml's defaults. */
export function testDatabase() {
  const env = process.env;
  return {
    host: env.SODELI_E2E_DB_HOST ?? "127.0.0.1",
    port: Number(env.SODELI_E2E_DB_PORT ?? 3306),
    name: env.SODELI_E2E_DB_NAME ?? "sodeli_test",
    user: env.SODELI_E2E_DB_USER ?? "sodeli",
    password: env.SODELI_E2E_DB_PASSWORD ?? "sodeli",
  };
}

/** Writes the test server's config.php. */
export function writeServerConfig(): string {
  const db = testDatabase();
  fs.mkdirSync(TMP_DIR, { recursive: true });
  fs.writeFileSync(
    SERVER_CONFIG,
    `<?php\n\n// Written by app/e2e/support/env.ts for the end-to-end tests.\nreturn ${phpArray({ debug: true, db, files: FILES, mail: MAIL, backup: { webdav: BACKUP_DAV } })};\n`,
  );
  return SERVER_CONFIG;
}

function phpArray(value: unknown): string {
  if (typeof value === "object" && value !== null) {
    return `[${Object.entries(value)
      .map(([key, entry]) => `${JSON.stringify(key)} => ${phpArray(entry)}`)
      .join(", ")}]`;
  }
  return typeof value === "string" ? `'${value.replace(/['\\]/g, "\\$&")}'` : String(value);
}
