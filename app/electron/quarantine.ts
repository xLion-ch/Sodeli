import { execFile } from "node:child_process";
import { writeFile } from "node:fs/promises";
import { promisify } from "node:util";

/**
 * Marks a file the app saved as come from elsewhere, as browsers mark downloads, since it may hold what others wrote
 * in a shared space: on macOS the quarantine attribute, so Gatekeeper checks it before it runs; on Windows the Mark of
 * the Web, the Internet zone, so Windows and Office open it with care. Linux has no such mark. Where the disk can't
 * keep one, such as a FAT stick, the file stays as it is.
 */
export async function markAsDownloaded(filePath: string, now = Date.now()): Promise<void> {
  try {
    if (process.platform === "darwin") {
      await promisify(execFile)("/usr/bin/xattr", ["-w", "com.apple.quarantine", quarantineValue(now), filePath]);
    } else if (process.platform === "win32") {
      // Unverified: written on a Mac.
      await writeFile(`${filePath}:Zone.Identifier`, ZONE_IDENTIFIER);
    }
  } catch {
    // The file is saved; only its mark is missing.
  }
}

/** macOS's quarantine attribute: flags (a download, not yet checked), the time in hex seconds, the app that saved it. */
export function quarantineValue(now: number): string {
  return `0081;${Math.floor(now / 1000).toString(16)};Sodeli;`;
}

/** The Mark of the Web: zone 3, the Internet. */
export const ZONE_IDENTIFIER = "[ZoneTransfer]\r\nZoneId=3\r\n";
