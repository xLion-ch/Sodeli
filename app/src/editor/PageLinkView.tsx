import { PlainPageIcon } from "../components/PageIcon";
import { useLinkTarget } from "./pageTitles";

/**
 * A page link in the text (PageLink.tsx): the page's title as it is now, dimmed and struck through in the trash. Plain
 * elements, not Mantine's: BlockNote renders inline content outside the MantineProvider.
 */
export function PageLinkView({ page, editor }: { page: string; editor: object }) {
  const { target, title, open } = useLinkTarget(editor, page);
  return (
    <a
      href={`#${page}`}
      data-page-link={page}
      onClick={(event) => {
        event.preventDefault();
        if (target) open(event.metaKey || event.ctrlKey);
      }}
      style={{
        color: target && !target.trashed ? "var(--mantine-color-anchor)" : "var(--mantine-color-dimmed)",
        textDecoration: target?.trashed ? "line-through" : "none",
        cursor: target ? "pointer" : "default",
        borderBottom: "1px solid currentColor",
        whiteSpace: "nowrap",
      }}
    >
      <span style={{ marginRight: 4 }}>
        <PlainPageIcon icon={target?.icon ?? null} size={17} database={target?.database} />
      </span>
      {title}
    </a>
  );
}
