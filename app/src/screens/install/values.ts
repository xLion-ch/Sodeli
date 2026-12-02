import type { MailInput } from "../../api/client";
import { t } from "../../i18n";
import { TEXTS, type TextId } from "../../i18n/texts";

/** A token for the cron, made in the browser, since the installer shows its address before config.php is written. */
export function makeCronToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

/** The email settings the installer starts from. */
export const NO_MAIL: MailInput = {
  from: "",
  fromName: "Sodeli",
  host: "",
  port: 587,
  encryption: "tls",
  username: "",
  password: "",
};

/** A check's name (Install\Requirements); an id this app doesn't know, as it is. */
export function requirementLabel(id: string): string {
  const key = `requirement.${id}`;
  return key in TEXTS.en ? t(key as TextId) : id;
}
