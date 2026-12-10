import { Container, Stack, Tabs, Text, Title } from "@mantine/core";
import { IconAdjustments, IconDatabase, IconServer, IconShieldLock, type Icon } from "@tabler/icons-react";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { type ComponentType, useEffect } from "react";
import { useSession } from "../../auth/session";
import { t } from "../../i18n";
import type { TextId } from "../../i18n/texts";
import { phone } from "../../installed";
import { router } from "../../router";
import { BackupSection } from "./BackupSection";
import { CalendarPasswordsSection } from "./CalendarPasswordsSection";
import { DevicesSection } from "./DevicesSection";
import { EncryptionSection } from "./EncryptionSection";
import { FileTrashSection } from "./FileTrashSection";
import { InvitationsSection } from "./InvitationsSection";
import { PasskeysSection } from "./PasskeysSection";
import { PasswordSection } from "./PasswordSection";
import { PreferencesSection } from "./PreferencesSection";
import { RemindersSection } from "./RemindersSection";
import { ReplacementsSection } from "./ReplacementsSection";
import { ServerSection } from "./ServerSection";
import { type SettingsLayout, SettingsLayoutContext } from "./settingsLayout";
import { SyncHistorySection } from "./SyncHistorySection";
import { TwoFactorSection } from "./TwoFactorSection";
import { UsersSection } from "./UsersSection";

interface SettingsTab {
  id: string;
  title: TextId;
  icon: Icon;
  /** Each section with its id, as SettingsSection takes it. */
  sections: [id: string, ComponentType][];
  adminOnly?: boolean;
}

/** The settings' tabs, and the sections in each. */
const TABS: SettingsTab[] = [
  {
    id: "general",
    title: "settings.general",
    icon: IconAdjustments,
    sections: [
      ["preferences", PreferencesSection],
      ["replacements", ReplacementsSection],
      ["reminders", RemindersSection],
    ],
  },
  {
    id: "security",
    title: "settings.security",
    icon: IconShieldLock,
    sections: [
      ["password", PasswordSection],
      ["passkeys", PasskeysSection],
      ["twoFactor", TwoFactorSection],
      ["encryption", EncryptionSection],
      ["devices", DevicesSection],
      ["calendarPasswords", CalendarPasswordsSection],
    ],
  },
  {
    id: "data",
    title: "settings.data",
    icon: IconDatabase,
    sections: [
      ["syncHistory", SyncHistorySection],
      ["fileTrash", FileTrashSection],
      ["backup", BackupSection],
    ],
  },
  {
    id: "admin",
    title: "settings.admin",
    icon: IconServer,
    adminOnly: true,
    sections: [
      ["invitations", InvitationsSection],
      ["users", UsersSection],
      ["serverSettings", ServerSection],
    ],
  },
];

/** The tab that has the section `id`. */
function tabOf(id: string | undefined): string | undefined {
  return TABS.find((tab) => tab.sections.some(([section]) => section === id))?.id;
}

/**
 * "/settings": the account's settings, in tabs, "/settings?tab=…"; "/settings?section=…" opens the tab that has the
 * section. On a phone, a list of the sections, under their tabs' names, each of which opens as a screen of its own,
 * "/settings?section=…", which the system's back leaves again.
 */
export function Settings() {
  const session = useSession();
  const navigate = useNavigate();
  const { section, tab } = useSearch({ from: "/logged-in/settings" });
  const tabs = TABS.filter((each) => !each.adminOnly || session?.user.isAdmin);
  // A section asked for, in its tab: scrolled to.
  useEffect(() => {
    if (!phone && section) document.querySelector(`[data-settings-id="${CSS.escape(section)}"]`)?.scrollIntoView();
  }, [section]);

  if (phone) {
    const layout: SettingsLayout = section
      ? {
          kind: "one",
          id: section,
          back: () =>
            router.history.canGoBack() ? router.history.back() : void navigate({ to: "/settings", search: {} }),
        }
      : { kind: "list", open: (id) => void navigate({ to: "/settings", search: { section: id } }) };
    return (
      <Container size="sm" px={0}>
        <SettingsLayoutContext value={layout}>
          {layout.kind === "list" && <Title order={2}>{t("settings.title")}</Title>}
          {tabs.map((each) => (
            <Stack key={each.id} gap={0} data-settings-group={each.id}>
              {layout.kind === "list" && (
                <Text size="xs" fw={600} c="dimmed" tt="uppercase" mt="lg" mb={4} px="sm">
                  {t(each.title)}
                </Text>
              )}
              {each.sections.map(([id, Section]) => (
                <Section key={id} />
              ))}
            </Stack>
          ))}
        </SettingsLayoutContext>
      </Container>
    );
  }

  const open = tabs.find((each) => each.id === tab)?.id ?? (section && tabOf(section)) ?? tabs[0]!.id;
  return (
    <Container size="sm" px={0}>
      <SettingsLayoutContext value={{ kind: "all" }}>
        <Title order={2} mb="md">
          {t("settings.title")}
        </Title>
        <Tabs
          value={open}
          keepMounted={false}
          onChange={(value) => value && void navigate({ to: "/settings", search: { tab: value }, replace: true })}
        >
          <Tabs.List mb="xl">
            {tabs.map(({ id, title, icon: TabIcon }) => (
              <Tabs.Tab key={id} value={id} leftSection={<TabIcon size={16} />}>
                {t(title)}
              </Tabs.Tab>
            ))}
          </Tabs.List>
          {tabs.map((each) => (
            <Tabs.Panel key={each.id} value={each.id}>
              <Stack gap="xl">
                {each.sections.map(([id, Section]) => (
                  <Section key={id} />
                ))}
              </Stack>
            </Tabs.Panel>
          ))}
        </Tabs>
      </SettingsLayoutContext>
    </Container>
  );
}
