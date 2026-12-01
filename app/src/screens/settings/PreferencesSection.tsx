import { Input, SegmentedControl, Switch } from "@mantine/core";
import { t } from "../../i18n";
import { changeAccountSettings, loadAccountSettings, RECENT_MAX } from "../../store/accountSettings";
import { useLocalQuery, useStore } from "../../store/useStore";
import { SettingsSection } from "./SettingsSection";

/** The account's preferences, the same on all its devices (store/accountSettings.ts). */
export function PreferencesSection() {
  const store = useStore();
  const settings = useLocalQuery(loadAccountSettings, []);
  if (!settings) return null;
  return (
    <SettingsSection title={t("preferences.title")} text={t("preferences.text")}>
      <Input.Wrapper label={t("preferences.recentPages")} description={t("preferences.recentPagesText")}>
        <SegmentedControl
          mt={6}
          aria-label={t("preferences.recentPages")}
          value={String(settings.recentPages)}
          onChange={(value) => void changeAccountSettings(store, { recentPages: Number(value) })}
          data={Array.from({ length: RECENT_MAX + 1 }, (_, count) => String(count))}
        />
      </Input.Wrapper>
      <Switch
        label={t("preferences.hideCompletedTasks")}
        description={t("preferences.hideCompletedTasksText")}
        checked={settings.hideCompletedTasks}
        onChange={(event) => void changeAccountSettings(store, { hideCompletedTasks: event.currentTarget.checked })}
      />
    </SettingsSection>
  );
}
