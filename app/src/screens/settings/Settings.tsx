import { Container, Stack, Title } from "@mantine/core";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { useSession } from "../../auth/session";
import { t } from "../../i18n";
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
import { ServerSection } from "./ServerSection";
import { type SettingsLayout, SettingsLayoutContext } from "./settingsLayout";
import { SyncHistorySection } from "./SyncHistorySection";
import { TwoFactorSection } from "./TwoFactorSection";
import { UsersSection } from "./UsersSection";

/**
 * "/settings": the account's settings, one section after another. On a phone, a list of the sections, each of which
 * opens as a screen of its own, "/settings?section=…", which the system's back leaves again.
 */
export function Settings() {
  const session = useSession();
  const navigate = useNavigate();
  const { section } = useSearch({ from: "/logged-in/settings" });
  const layout: SettingsLayout = !phone
    ? { kind: "all" }
    : section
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
        <Stack gap={layout.kind === "all" ? "xl" : 0}>
          {layout.kind !== "one" && (
            <Title order={2} mb={layout.kind === "list" ? "md" : undefined}>
              {t("settings.title")}
            </Title>
          )}
          <PreferencesSection />
          <PasswordSection />
          <PasskeysSection />
          <TwoFactorSection />
          <EncryptionSection />
          <DevicesSection />
          <SyncHistorySection />
          <CalendarPasswordsSection />
          <RemindersSection />
          <FileTrashSection />
          <BackupSection />
          {session?.user.isAdmin && <InvitationsSection />}
          {session?.user.isAdmin && <UsersSection />}
          {session?.user.isAdmin && <ServerSection />}
        </Stack>
      </SettingsLayoutContext>
    </Container>
  );
}
