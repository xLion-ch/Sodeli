import { pickLanguage, translate, type TextId } from "./texts";

/** Picked once, from the browser's or the system's languages: the same on the web and in the desktop app. */
export const language = pickLanguage(navigator.languages);

/** A text in the page's language. Call it when the text is shown, not when a module loads. */
export function t(id: TextId, values?: Record<string, string | number>): string {
  return translate(language, id, values);
}
