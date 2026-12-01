import type { BlockNoteEditor } from "@blocknote/core";
import { useEditorState } from "@blocknote/react";
import { t } from "../i18n";
import { headingsOf, type TocHeading } from "./toc";

// Any schema's editor, as BlockNote's own hooks take it.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyEditor = BlockNoteEditor<any, any, any>;

// Plain elements, not Mantine's: BlockNote renders blocks outside the MantineProvider (as Callout.tsx says).
export function TableOfContentsView({ editor }: { editor: AnyEditor }) {
  const headings: TocHeading[] = useEditorState({
    editor,
    on: "change",
    selector: ({ editor }) => headingsOf(editor.document as Parameters<typeof headingsOf>[0]),
  });
  return (
    <nav
      contentEditable={false}
      aria-label={t("editor.toc")}
      data-toc
      style={{
        width: "100%",
        padding: "4px 0 4px var(--mantine-spacing-sm)",
        borderLeft: "2px solid var(--mantine-color-default-border)",
      }}
    >
      {headings.length === 0 ? (
        <div style={{ color: "var(--mantine-color-dimmed)", fontSize: "var(--mantine-font-size-sm)" }}>
          {t("editor.tocEmpty")}
        </div>
      ) : (
        headings.map((heading) => <Entry key={heading.id} heading={heading} editor={editor} />)
      )}
    </nav>
  );
}

function Entry({ heading, editor }: { heading: TocHeading; editor: AnyEditor }) {
  return (
    <a
      href={`#${heading.id}`}
      onClick={(event) => {
        event.preventDefault();
        const element = editor.domElement?.querySelector(`[data-id="${CSS.escape(heading.id)}"]`);
        element?.scrollIntoView({ behavior: "smooth", block: "start" });
        if (editor.isEditable) editor.setTextCursorPosition(heading.id, "start");
      }}
      style={{
        display: "block",
        padding: "2px 0",
        paddingLeft: `calc(${heading.depth} * var(--mantine-spacing-md))`,
        color: "var(--mantine-color-anchor)",
        textDecoration: "none",
        fontSize: "var(--mantine-font-size-sm)",
      }}
    >
      {heading.text}
    </a>
  );
}
