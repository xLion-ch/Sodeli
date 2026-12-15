import { chosenLanguage } from "./chosen";
import { pickLanguage, translate, type TextId } from "./texts";

/** The browser's or the system's language: the same on the web and in the desktop app. */
export const systemLanguage = pickLanguage(navigator.languages);

/** The account's choice, else the system's. Picked once, as the page starts: another choice reloads it. */
export const language = chosenLanguage() ?? systemLanguage;

/** A text in the page's language. Call it when the text is shown, not when a module loads. */
export function t(id: TextId, values?: Record<string, string | number>): string {
  return translate(language, id, values);
}
