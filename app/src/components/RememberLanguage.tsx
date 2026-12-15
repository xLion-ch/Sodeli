import { useEffect } from "react";
import { rememberLanguage } from "../i18n/chosen";
import { loadAccountSettings } from "../store/accountSettings";
import { useLocalQuery, useStore } from "../store/useStore";

/** Keeps the account's language, also one chosen on another device, for the page's next start (i18n/chosen.ts). */
export function RememberLanguage() {
  const store = useStore();
  const settings = useLocalQuery(loadAccountSettings, []);
  const language = settings?.appLanguage;
  useEffect(() => {
    if (language !== undefined) rememberLanguage(store.name, language);
  }, [store, language]);
  return null;
}
