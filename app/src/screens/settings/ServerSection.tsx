import { Accordion, Alert, Anchor, Button, Group, Loader, Stack, Text } from "@mantine/core";
import { IconAlertCircle, IconArrowBackUp, IconCheck, IconDownload, IconRefresh } from "@tabler/icons-react";
import { useCallback, useEffect, useState } from "react";
import { api, ApiError, type ServerStatus, type UpdatePolicy } from "../../api/client";
import { formError } from "../../components/formErrors";
import { t } from "../../i18n";
import { timeAgo } from "../../i18n/time";
import { Requirements } from "../install/Requirements";
import { UpdatePolicyInput } from "../install/UpdatePolicyInput";
import { SettingsSection } from "./SettingsSection";
import { updateErrorText, updateLogText, updateStepText } from "./updateTexts";

/**
 * The admin's: Sodeli's version on the server and its updates (GET /api/admin/server). An update the admin starts
 * here runs a step per request (POST /api/admin/update/step) until it's done, as the cron's does; one the cron started
 * goes on here too. Going back to the previous version, and switching to a version uploaded by FTP, too.
 */
export function ServerSection() {
  const [status, setStatus] = useState<ServerStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [installed, setInstalled] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    api
      .server(controller.signal)
      .then(setStatus)
      .catch((caught: unknown) => {
        if (!controller.signal.aborted) setError(formError(caught).message);
      });
    return () => controller.abort();
  }, []);

  /** Runs an action, then carries an update on, step by step, until it's done or failed. */
  const run = useCallback(async (action: () => Promise<ServerStatus>) => {
    setBusy(true);
    setError(null);
    try {
      let next = await action();
      setStatus(next);
      const target = next.state?.version ?? null;
      while (next.state && next.state.step !== "failed") {
        next = await api.update("step");
        setStatus(next);
      }
      if (target !== null && !next.state && next.version !== target) {
        // This request still ran the old code; the next one runs the new.
        next = await api.server();
        setStatus(next);
      }
      if (target !== null && !next.state) setInstalled(target);
    } catch (caught) {
      setError(
        caught instanceof ApiError && caught.status === 409 && caught.code
          ? updateErrorText(caught.code)
          : formError(caught).message,
      );
    } finally {
      setBusy(false);
    }
  }, []);

  const setPolicy = (policy: UpdatePolicy) => void run(() => api.updatePolicy(policy));

  if (!status) {
    return (
      <SettingsSection id="serverSettings" title={t("serverSettings.title")} text={t("serverSettings.text")}>
        {error ? (
          <Alert color="red" icon={<IconAlertCircle />}>
            {error}
          </Alert>
        ) : (
          <Loader size="sm" />
        )}
      </SettingsSection>
    );
  }

  const { available, state, lastCheck } = status;
  const underWay = state !== null && state.step !== "failed";
  const obstacle = status.obstacle;

  return (
    <SettingsSection id="serverSettings" title={t("serverSettings.title")} text={t("serverSettings.text")}>
      <div id="server" data-server-version={status.version}>
        <Text fw={500}>{t("serverSettings.version", { version: status.version })}</Text>
        {!available && !underWay && obstacle !== "dev" && (
          <Text size="sm" c="dimmed">
            {lastCheck.at === null
              ? t("serverSettings.neverChecked")
              : lastCheck.error
                ? t("serverSettings.checkFailed", {
                    time: timeAgo(lastCheck.at),
                    error: updateErrorText(lastCheck.error),
                  })
                : t("serverSettings.upToDate", { time: timeAgo(lastCheck.at) })}
          </Text>
        )}
      </div>

      {obstacle && (
        <Alert color={obstacle === "dev" ? "gray" : "orange"} icon={<IconAlertCircle />}>
          <Stack gap={4}>
            <Text size="sm">
              {obstacle === "dev"
                ? t("serverSettings.obstacle.dev")
                : obstacle === "not-writable"
                  ? t("serverSettings.obstacle.notWritable")
                  : t("serverSettings.obstacle.extension", { extension: obstacle })}
            </Text>
            {obstacle !== "dev" && <Text size="sm">{t("serverSettings.byFtp")}</Text>}
          </Stack>
        </Alert>
      )}

      {installed && (
        <Alert color="teal" icon={<IconCheck />} data-update-installed={installed}>
          <Group justify="space-between" gap="xs">
            <Text size="sm">{t("serverSettings.installed", { version: installed })}</Text>
            <Button
              size="xs"
              variant="light"
              leftSection={<IconRefresh size={14} />}
              onClick={() => window.location.reload()}
            >
              {t("serverSettings.reload")}
            </Button>
          </Group>
        </Alert>
      )}

      {available && !underWay && (
        <Alert color="blue" icon={<IconDownload />} data-update-available={available.version}>
          <Stack gap="xs" align="flex-start">
            <Text size="sm">
              {t("serverSettings.available", { version: available.version })}
              {available.notes && (
                <>
                  {" "}
                  <Anchor href={available.notes} target="_blank" rel="noreferrer" size="sm">
                    {t("serverSettings.notes")}
                  </Anchor>
                </>
              )}
            </Text>
            {!available.sameMajor && <Text size="sm">{t("serverSettings.major")}</Text>}
            {available.problems.length > 0 ? (
              <Text size="sm" c="red">
                {t("serverSettings.cantRun", { problems: available.problems.map(updateErrorText).join(", ") })}
              </Text>
            ) : (
              obstacle === null && (
                <Button size="xs" loading={busy} onClick={() => void run(() => api.update("start"))}>
                  {t("serverSettings.install", { version: available.version })}
                </Button>
              )
            )}
          </Stack>
        </Alert>
      )}

      {underWay && (
        <Alert color="blue" icon={<Loader size={16} />} data-update-step={state.step}>
          <Stack gap="xs" align="flex-start">
            <Text size="sm">
              {busy
                ? t("serverSettings.installing", { version: state.version, step: updateStepText(state.step) })
                : t("serverSettings.underWay", { version: state.version })}
            </Text>
            {!busy && (
              <Button size="xs" onClick={() => void run(() => api.update("step"))}>
                {t("common.continue")}
              </Button>
            )}
          </Stack>
        </Alert>
      )}

      {state?.step === "failed" && !busy && (
        <Alert color="red" icon={<IconAlertCircle />} data-update-failed>
          {t("serverSettings.failed", {
            version: state.version,
            error: updateErrorText(state.error ?? "failed"),
            running: status.version,
          })}
        </Alert>
      )}

      {status.uploaded && !underWay && (
        <Alert color="blue" icon={<IconDownload />}>
          <Stack gap="xs" align="flex-start">
            <Text size="sm">{t("serverSettings.uploaded", { version: status.uploaded })}</Text>
            <Button
              size="xs"
              loading={busy}
              onClick={() => void run(() => api.updateFromFolder(status.uploaded ?? ""))}
            >
              {t("serverSettings.switch", { version: status.uploaded })}
            </Button>
          </Stack>
        </Alert>
      )}

      {error && (
        <Alert color="red" icon={<IconAlertCircle />}>
          {error}
        </Alert>
      )}

      {obstacle !== "dev" && (
        <>
          <UpdatePolicyInput value={status.policy} onChange={setPolicy} disabled={busy} />
          <Text size="sm" c="dimmed">
            {!status.cron.configured
              ? t("serverSettings.cronOff")
              : status.cron.lastRunAt
                ? t("serverSettings.cron", { time: timeAgo(status.cron.lastRunAt) })
                : t("serverSettings.cronNever")}
          </Text>
          {status.cron.tokenInAddressAt && (
            <Alert color="orange" icon={<IconAlertCircle />}>
              {t("serverSettings.cronTokenInAddress", { time: timeAgo(status.cron.tokenInAddressAt) })}
            </Alert>
          )}
        </>
      )}

      <Group gap="sm">
        {obstacle !== "dev" && (
          <Button
            variant="default"
            loading={busy}
            leftSection={<IconRefresh size={16} />}
            onClick={() => void run(() => api.update("check"))}
          >
            {t("serverSettings.check")}
          </Button>
        )}
        {status.previous && !underWay && (
          <Button
            variant="default"
            loading={busy}
            leftSection={<IconArrowBackUp size={16} />}
            onClick={() => void run(() => api.update("rollback"))}
          >
            {t("serverSettings.rollback", { version: status.previous })}
          </Button>
        )}
      </Group>

      <Accordion variant="contained" chevronPosition="left">
        {status.log.length > 0 && (
          <Accordion.Item value="log">
            <Accordion.Control>{t("serverSettings.log")}</Accordion.Control>
            <Accordion.Panel>
              <Stack gap={4}>
                {status.log.map((entry, index) => (
                  <Group key={index} gap="xs" wrap="nowrap" align="flex-start">
                    <Text size="xs" c="dimmed" style={{ whiteSpace: "nowrap" }}>
                      {timeAgo(entry.at)}
                    </Text>
                    <Text size="xs" c={entry.level === "error" ? "red" : undefined} style={{ wordBreak: "break-word" }}>
                      {updateLogText(entry)}
                    </Text>
                  </Group>
                ))}
              </Stack>
            </Accordion.Panel>
          </Accordion.Item>
        )}
        <Accordion.Item value="requirements">
          <Accordion.Control>{t("serverSettings.requirements")}</Accordion.Control>
          <Accordion.Panel>
            <Requirements checks={status.requirements} />
          </Accordion.Panel>
        </Accordion.Item>
      </Accordion>
    </SettingsSection>
  );
}
