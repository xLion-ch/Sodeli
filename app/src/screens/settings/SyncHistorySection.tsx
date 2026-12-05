import { NavLink, ScrollArea, SegmentedControl, Text, ThemeIcon, Tooltip } from "@mantine/core";
import { IconCloudDownload, IconCloudUpload } from "@tabler/icons-react";
import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { pageTitle } from "../../components/pageTitle";
import { spaceLabel } from "../../components/spaceName";
import { language, t } from "../../i18n";
import type { TextId } from "../../i18n/texts";
import { timeAgo } from "../../i18n/time";
import { listSpaces } from "../../store/spaces";
import { type SyncHistoryEntry, syncHistory } from "../../store/syncHistory";
import { useLocalQuery } from "../../store/useStore";
import { SettingsSection } from "./SettingsSection";

const TYPES: Record<string, TextId> = {
  page: "syncHistory.page",
  block: "syncHistory.block",
  property: "syncHistory.property",
  view: "syncHistory.view",
  space: "syncHistory.space",
};

const exactTime = new Intl.DateTimeFormat(language, { dateStyle: "medium", timeStyle: "medium" });

/**
 * The sync history: the last changes this device sent to the server and received from it, the latest first, each
 * with its page, which it opens, what it changed, and when. Only this device's: another keeps its own.
 */
export function SyncHistorySection() {
  const navigate = useNavigate();
  const entries = useLocalQuery(syncHistory, []);
  const spaces = useLocalQuery(listSpaces, []);
  const [shown, setShown] = useState<"all" | SyncHistoryEntry["direction"]>("all");
  const listed = entries?.filter((entry) => shown === "all" || entry.direction === shown);
  const space = (id: string) => spaces?.find((candidate) => candidate.id === id);

  return (
    <SettingsSection id="syncHistory" title={t("syncHistory.title")} text={t("syncHistory.text")}>
      <SegmentedControl
        value={shown}
        onChange={(value) => setShown(value as typeof shown)}
        data={[
          { value: "all", label: t("syncHistory.all") },
          { value: "sent", label: t("syncHistory.sent") },
          { value: "received", label: t("syncHistory.received") },
        ]}
      />
      {listed?.length === 0 && (
        <Text size="sm" c="dimmed">
          {t("syncHistory.empty")}
        </Text>
      )}
      {listed && listed.length > 0 && (
        <ScrollArea.Autosize mah={420} type="auto" data-sync-history>
          {listed.map((entry) => {
            const where = space(entry.space);
            const sent = entry.direction === "sent";
            const what = t(TYPES[entry.type] ?? "syncHistory.other");
            const page = entry.page?.deleted === false ? entry.page : undefined;
            return (
              <NavLink
                key={entry.seq}
                component="button"
                onClick={() =>
                  page &&
                  void navigate({ to: "/spaces/$space/pages/$page", params: { space: page.space, page: page.id } })
                }
                leftSection={
                  <Tooltip label={sent ? t("syncHistory.sentOne") : t("syncHistory.receivedOne")} withArrow>
                    <ThemeIcon variant="light" color={sent ? "blue" : "teal"} size="lg">
                      {sent ? <IconCloudUpload size={18} /> : <IconCloudDownload size={18} />}
                    </ThemeIcon>
                  </Tooltip>
                }
                label={entry.page ? pageTitle(entry.page) : what}
                description={
                  <span title={exactTime.format(entry.at)}>
                    {[
                      entry.page ? what : null,
                      entry.fields.join(", "),
                      (spaces?.length ?? 0) > 1 && where ? spaceLabel(where) : null,
                      timeAgo(new Date(entry.at).toISOString()),
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                }
                data-sync-entry={entry.direction}
              />
            );
          })}
        </ScrollArea.Autosize>
      )}
    </SettingsSection>
  );
}
