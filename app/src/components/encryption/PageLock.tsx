import { ActionIcon, Tooltip } from "@mantine/core";
import { IconLock, IconLockOpen } from "@tabler/icons-react";
import { t } from "../../i18n";
import type { TextId } from "../../i18n/texts";
import { useLocalQuery } from "../../store/useStore";
import { lockReason } from "./plain";

/** A lock, or an open lock, beside a page's buttons, which says why as the pointer rests on it. */
export function PageLock({ space, page }: { space: string; page: string }) {
  const reason = useLocalQuery((store) => lockReason(store, space, page), [space, page]);
  if (reason === undefined) return null;
  const label = t(`lock.${reason}` as TextId);
  return (
    <Tooltip label={label} multiline w={260} withArrow>
      <ActionIcon
        variant="subtle"
        color={reason === "encrypted" ? "teal" : "gray"}
        aria-label={label}
        data-lock={reason}
        style={{ cursor: "default" }}
      >
        {reason === "encrypted" ? <IconLock size={18} /> : <IconLockOpen size={18} />}
      </ActionIcon>
    </Tooltip>
  );
}
