import { Alert, Badge, Button, Group, Loader, Modal, Stack, Text, ThemeIcon } from "@mantine/core";
import { IconAlertCircle, IconDeviceDesktop, IconWorld } from "@tabler/icons-react";
import { useEffect, useState } from "react";
import { api, type Device } from "../../api/client";
import { requestLogout } from "../../auth/logout";
import { formError } from "../../components/formErrors";
import { t } from "../../i18n";
import { timeAgo } from "../../i18n/time";
import { SettingsSection } from "./SettingsSection";

/** Every device logged in to the account, each of which can be logged out from here. */
export function DevicesSection() {
  const [devices, setDevices] = useState<Device[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [revoking, setRevoking] = useState<Device | null>(null);

  // Counts up to load the list again.
  const [loads, setLoads] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    api
      .devices(controller.signal)
      .then(({ devices }) => {
        setDevices(devices);
        setError(null);
      })
      .catch((caught: unknown) => {
        if (!controller.signal.aborted) setError(formError(caught).message);
      });
    return () => controller.abort();
  }, [loads]);

  return (
    <SettingsSection id="devices" title={t("devices.title")} text={t("devices.text")}>
      {error && (
        <Alert color="red" icon={<IconAlertCircle />}>
          {error}
        </Alert>
      )}
      {!devices && !error && <Loader size="sm" />}
      {devices && (
        <Stack gap="sm">
          {devices.map((device) => (
            <Group key={device.id} justify="space-between" wrap="nowrap">
              <Group gap="sm" wrap="nowrap" style={{ minWidth: 0 }}>
                <ThemeIcon variant="light" color="gray" size="lg">
                  {device.name.startsWith("Sodeli") ? <IconDeviceDesktop size={18} /> : <IconWorld size={18} />}
                </ThemeIcon>
                <div style={{ minWidth: 0 }}>
                  <Group gap="xs" wrap="nowrap">
                    <Text size="sm" fw={500} truncate>
                      {device.name}
                    </Text>
                    {device.current && (
                      <Badge size="xs" variant="light">
                        {t("devices.current")}
                      </Badge>
                    )}
                  </Group>
                  <Text size="xs" c="dimmed">
                    {t("devices.lastSeen", { time: timeAgo(device.lastSeenAt) })}
                  </Text>
                </div>
              </Group>
              <Button
                variant="subtle"
                color="red"
                size="xs"
                // This device asks in LogoutModal, which says what logging out deletes here.
                onClick={() => (device.current ? void requestLogout() : setRevoking(device))}
              >
                {t("auth.logout")}
              </Button>
            </Group>
          ))}
        </Stack>
      )}
      <RevokeModal
        device={revoking}
        onClose={() => setRevoking(null)}
        onRevoked={() => {
          setRevoking(null);
          setLoads((count) => count + 1);
        }}
      />
    </SettingsSection>
  );
}

function RevokeModal({
  device,
  onClose,
  onRevoked,
}: {
  device: Device | null;
  onClose: () => void;
  onRevoked: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const revoke = async () => {
    if (!device) return;
    setBusy(true);
    setError(null);
    try {
      await api.deleteDevice(device.id);
      onRevoked();
    } catch (caught) {
      setError(formError(caught).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal opened={device !== null} onClose={onClose} title={t("devices.revokeTitle")} centered>
      <Stack gap="md">
        <Text size="sm">{t("devices.revokeOther", { name: device?.name ?? "" })}</Text>
        {error && (
          <Alert color="red" icon={<IconAlertCircle />}>
            {error}
          </Alert>
        )}
        <Group justify="flex-end">
          <Button variant="default" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button color="red" loading={busy} onClick={() => void revoke()}>
            {t("auth.logout")}
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}
