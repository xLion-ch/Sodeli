import { Input, SegmentedControl, Select } from "@mantine/core";
import { IconLanguage } from "@tabler/icons-react";
import { systemLanguage, t } from "../../i18n";
import { readLanguage, rememberLanguage } from "../../i18n/chosen";
import { type Language, LANGUAGES } from "../../i18n/texts";
import { changeAccountSettings, loadAccountSettings, RECENT_MAX } from "../../store/accountSettings";
import { personalSpace } from "../../store/favorites";
import { useLocalQuery, useStore } from "../../store/useStore";
import { SettingsSection } from "./SettingsSection";

/** Each in itself, so that its speakers find it whatever language the app is in. */
const LANGUAGE_NAMES: Record<Language, string> = { en: "English", de: "Deutsch", fr: "Français", it: "Italiano" };
const AUTOMATIC = "automatic";

/** The account's preferences, the same on all its devices (store/accountSettings.ts). */
export function PreferencesSection() {
  const store = useStore();
  const settings = useLocalQuery(loadAccountSettings, []);
  // Where they go, which the first sync tells: until then, a change would go nowhere.
  const personal = useLocalQuery(personalSpace, []);
  if (!settings) return null;
  // The page picks its language as it starts (i18n/index.ts), so it starts again.
  const chooseLanguage = async (value: string | null) => {
    const appLanguage = readLanguage(value);
    const changed = await changeAccountSettings(store, { appLanguage, language: appLanguage ?? systemLanguage });
    if (!changed) return;
    rememberLanguage(store.name, appLanguage);
    window.location.reload();
  };
  return (
    <SettingsSection id="preferences" title={t("preferences.title")} text={t("preferences.text")}>
      <Select
        label={t("preferences.language")}
        description={t("preferences.languageText")}
        leftSection={<IconLanguage size={16} />}
        maw={320}
        allowDeselect={false}
        disabled={!personal}
        value={settings.appLanguage ?? AUTOMATIC}
        onChange={(value) => void chooseLanguage(value)}
        data={[
          {
            value: AUTOMATIC,
            label: t("preferences.languageAutomatic", { language: LANGUAGE_NAMES[systemLanguage] }),
          },
          ...LANGUAGES.map((value) => ({ value, label: LANGUAGE_NAMES[value] })),
        ]}
      />
      <Input.Wrapper label={t("preferences.recentPages")} description={t("preferences.recentPagesText")}>
        <SegmentedControl
          mt={6}
          aria-label={t("preferences.recentPages")}
          value={String(settings.recentPages)}
          disabled={!personal}
          onChange={(value) => void changeAccountSettings(store, { recentPages: Number(value) })}
          data={Array.from({ length: RECENT_MAX + 1 }, (_, count) => String(count))}
        />
      </Input.Wrapper>
    </SettingsSection>
  );
}
