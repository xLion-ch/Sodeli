import { Container, Stack, Title } from "@mantine/core";
import { useSession } from "../../auth/session";
import { t } from "../../i18n";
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
import { TwoFactorSection } from "./TwoFactorSection";
import { UsersSection } from "./UsersSection";

/** "/settings": the account's settings, one section after another. */
export function Settings() {
  const session = useSession();

  return (
    <Container size="sm" px={0}>
      <Stack gap="xl">
        <Title order={2}>{t("settings.title")}</Title>
        <PreferencesSection />
        <PasswordSection />
        <PasskeysSection />
        <TwoFactorSection />
        <EncryptionSection />
        <DevicesSection />
        <CalendarPasswordsSection />
        <RemindersSection />
        <FileTrashSection />
        <BackupSection />
        {session?.user.isAdmin && <InvitationsSection />}
        {session?.user.isAdmin && <UsersSection />}
        {session?.user.isAdmin && <ServerSection />}
      </Stack>
    </Container>
  );
}
