import { t } from "../i18n";
import type { Page } from "../store/pages";

/** A page's title as shown: "Untitled" until it has one. */
export function pageTitle(page: Page): string {
  return page.title.trim() === "" ? t("pages.untitled") : page.title;
}
