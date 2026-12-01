import { Container, Stack, Title } from "@mantine/core";
import { useSession } from "../../auth/session";
import { t } from "../../i18n";
import { BackupSection } from "./BackupSection";
import { DevicesSection } from "./DevicesSection";
import { FileTrashSection } from "./FileTrashSection";
import { InvitationsSection } from "./InvitationsSection";
import { PasskeysSection } from "./PasskeysSection";
import { PreferencesSection } from "./PreferencesSection";
import { RemindersSection } from "./RemindersSection";
import { TwoFactorSection } from "./TwoFactorSection";

/** "/settings": the account's settings, one section after another. */
export function Settings() {
  const session = useSession();

  return (
    <Container size="sm" px={0}>
      <Stack gap="xl">
        <Title order={2}>{t("settings.title")}</Title>
        <PreferencesSection />
        <PasskeysSection />
        <TwoFactorSection />
        <DevicesSection />
        <RemindersSection />
        <FileTrashSection />
        <BackupSection />
        {session?.user.isAdmin && <InvitationsSection />}
      </Stack>
    </Container>
  );
}
