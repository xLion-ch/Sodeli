import { IconTable } from "@tabler/icons-react";
import { useEffect, useRef, useSyncExternalStore } from "react";
import { t } from "../i18n";
import { inlineDatabasesOf } from "./inlineDatabases";
import { linkContext, type LinkTarget } from "./pageTitles";

const NO_TITLES = new Map<string, LinkTarget>();

/** The block's element, which the editor's component fills; without one (a version shown read-only), a link. */
export function InlineDatabaseSlot({ block, database, editor }: { block: string; database: string; editor: object }) {
  const ref = useRef<HTMLDivElement>(null);
  const registry = inlineDatabasesOf(editor);
  useEffect(() => {
    const element = ref.current;
    if (!registry || !element) return;
    registry.add(block, element, database);
    return () => registry.remove(block, element);
  }, [registry, block, database]);
  const context = linkContext(editor);
  const titles = useSyncExternalStore(
    (listener) => context?.titles.subscribe(listener) ?? (() => {}),
    () => context?.titles.snapshot() ?? NO_TITLES,
  );
  if (registry)
    return <div ref={ref} contentEditable={false} data-inline-database={database} style={{ width: "100%" }} />;
  const target = titles.get(database);
  return (
    <div contentEditable={false} data-inline-database={database} style={{ padding: "4px 0" }}>
      <a
        href={`#${database}`}
        onClick={(event) => {
          event.preventDefault();
          if (target) context?.open(database, event.metaKey || event.ctrlKey);
        }}
        style={{ color: "var(--mantine-color-anchor)", fontWeight: 600 }}
      >
        <IconTable size="1em" stroke={1.5} style={{ verticalAlign: "-0.125em", marginRight: 4 }} />
        {target ? target.title.trim() || t("pages.untitled") : t("database.inline")}
      </a>
    </div>
  );
}
