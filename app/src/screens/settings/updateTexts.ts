import { t } from "../../i18n";
import type { TextId } from "../../i18n/texts";

/** An Update\UpdateError's code as words: "unreachable", "signature", "extension:zip" … */
export function updateErrorText(code: string): string {
  if (code.startsWith("extension:")) return t("updateError.extension");
  const id = `updateError.${code.replace(/-(\w)/g, (_, letter: string) => letter.toUpperCase())}`;
  return id in ERRORS ? t(id as TextId) : t("updateError.failed");
}

const ERRORS = Object.fromEntries(
  [
    "unreachable",
    "signature",
    "checksum",
    "tooLarge",
    "packageInvalid",
    "files",
    "notWritable",
    "php",
    "format",
    "busy",
    "manifestInvalid",
    "failed",
  ].map((name) => [`updateError.${name}`, true]),
);

/** An entry of the update log (Update\UpdateLog) as a line. */
export function updateLogText(entry: { event: string; version: string; detail: string }): string {
  const values = { version: entry.version, detail: entry.detail };
  switch (entry.event) {
    case "available":
      return t("updateLog.available", values);
    case "started":
      return t("updateLog.started", values);
    case "migrated":
      return t("updateLog.migrated", values);
    case "installed":
      return t("updateLog.installed", values);
    case "failed":
      return t("updateLog.failed", values);
    case "rolled-back":
      return t("updateLog.rolledBack", values);
    case "fell-back":
      return t("updateLog.fellBack", values);
    case "check-failed":
      return t("updateLog.checkFailed", values);
    default:
      return `${entry.event} ${entry.version} ${entry.detail}`.trim();
  }
}

/** An update's step, as in "Installing 0.3.140: unpacking …". */
export function updateStepText(step: string): string {
  const id = `serverSettings.step.${step}`;
  return ["download", "verify", "unpack", "check", "migrate", "switch", "tidy"].includes(step) ? t(id as TextId) : step;
}
