import { PlainPageIcon } from "../components/PageIcon";
import { useLinkTarget } from "./pageTitles";

/**
 * A link-to-page block (LinkToPage.tsx): the page's icon and title, dimmed and struck through in the trash. Plain
 * elements, not Mantine's: BlockNote renders blocks outside the MantineProvider.
 */
export function LinkToPageView({ page, editor }: { page: string; editor: object }) {
  const { target, title, open } = useLinkTarget(editor, page);
  return (
    <a
      href={`#${page}`}
      contentEditable={false}
      data-link-to-page={page}
      onClick={(event) => {
        event.preventDefault();
        if (target) open(event.metaKey || event.ctrlKey);
      }}
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 6,
        padding: "2px 6px",
        margin: "0 -6px",
        borderRadius: "var(--mantine-radius-sm)",
        color: target && !target.trashed ? "var(--mantine-color-text)" : "var(--mantine-color-dimmed)",
        textDecoration: target?.trashed ? "line-through" : "none",
        cursor: target ? "pointer" : "default",
        fontWeight: 500,
      }}
    >
      <PlainPageIcon icon={target?.icon ?? null} size={20} database={target?.database} />
      <span style={{ borderBottom: "1px solid var(--mantine-color-default-border)" }}>{title}</span>
    </a>
  );
}
