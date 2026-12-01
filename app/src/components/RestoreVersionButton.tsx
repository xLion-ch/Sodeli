import { Button } from "@mantine/core";
import { IconRestore } from "@tabler/icons-react";
import { t } from "../i18n";
import { restorePage } from "../store/pages";
import { useStore } from "../store/useStore";
import { restoreVersion, type Snapshot } from "../store/versions";

/**
 * Restores a version of a page: on top of the page as it is, or, for a page in the trash, after taking it out of the
 * trash, with its subpages.
 */
export function RestoreVersionButton({
  space,
  page,
  snapshot,
  inTrash,
  onDone,
}: {
  space: string;
  page: string;
  snapshot: Snapshot;
  inTrash: boolean;
  onDone: () => void;
}) {
  const store = useStore();
  return (
    <Button
      size="xs"
      variant="light"
      leftSection={<IconRestore size={14} />}
      onClick={() => {
        onDone();
        void (async () => {
          if (inTrash) await restorePage(store, space, page);
          await restoreVersion(store, space, page, snapshot);
        })();
      }}
    >
      {inTrash ? t("history.restoreFromTrash") : t("history.restore")}
    </Button>
  );
}
