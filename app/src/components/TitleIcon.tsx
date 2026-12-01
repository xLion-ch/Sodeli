import { Tooltip, UnstyledButton } from "@mantine/core";
import { t } from "../i18n";
import { type Page, setPageIcon } from "../store/pages";
import { useStore } from "../store/useStore";
import { IconPicker } from "./IconPicker";
import { PageIcon } from "./PageIcon";

/**
 * A page's icon, left of its title, picked or removed from a popover (IconPicker). A page without one shows its
 * symbol on a plain tile, which picks one too.
 */
export function TitleIcon({ page, editable }: { page: Page; editable: boolean }) {
  const store = useStore();
  const icon = <PageIcon icon={page.icon} size={44} database={page.kind === "database"} />;
  if (!editable) return icon;
  const label = page.icon === null ? t("icons.add") : t("icons.change");
  return (
    <IconPicker value={page.icon} onPick={(next) => void setPageIcon(store, page.space, page.id, next)}>
      <Tooltip label={label} withArrow>
        <UnstyledButton aria-label={label} style={{ display: "flex", borderRadius: "var(--mantine-radius-md)" }}>
          {icon}
        </UnstyledButton>
      </Tooltip>
    </IconPicker>
  );
}
