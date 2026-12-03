import type { BlockNoteEditor } from "@blocknote/core";
import { useEditorState } from "@blocknote/react";
import { IconSettings } from "@tabler/icons-react";
import { t } from "../i18n";
import { headingNumbers, headingsOf, TOC_MAX_DEPTH, type TocHeading, tocSettings } from "./toc";
import { useTocContext } from "./tocContext";

// Any schema's editor, as BlockNote's own hooks take it.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyEditor = BlockNoteEditor<any, any, any>;

// Plain elements, not Mantine's: BlockNote renders blocks outside the MantineProvider (as Callout.tsx says).
export function TableOfContentsView({
  editor,
  block,
}: {
  editor: AnyEditor;
  block: { id: string; props: Record<string, unknown> };
}) {
  const settings = tocSettings(block.props);
  const context = useTocContext(editor);
  // Every heading, numbered as the page numbers them, then those of the layers shown.
  const all: TocHeading[] = useEditorState({
    editor,
    on: "change",
    selector: ({ editor }) => headingsOf(editor.document as Parameters<typeof headingsOf>[0], TOC_MAX_DEPTH),
  });
  const headings = all.filter((heading) => heading.depth < settings.depth);
  const numbers = settings.numbered || context.numberHeadings ? headingNumbers(all) : null;
  return (
    <nav
      contentEditable={false}
      aria-label={settings.title || t("editor.toc")}
      data-toc
      style={{
        position: "relative",
        width: "100%",
        padding: "4px 0 4px var(--mantine-spacing-sm)",
        borderLeft: "2px solid var(--mantine-color-default-border)",
      }}
    >
      {context.openSettings && (
        <button
          type="button"
          className="sodeli-toc-settings"
          aria-label={t("toc.settings")}
          title={t("toc.settings")}
          onClick={() => context.openSettings?.(block.id)}
          style={{
            position: "absolute",
            top: 2,
            right: 0,
            display: "flex",
            padding: 4,
            border: 0,
            borderRadius: "var(--mantine-radius-sm)",
            background: "none",
            cursor: "pointer",
            color: "var(--mantine-color-dimmed)",
          }}
        >
          <IconSettings size={16} />
        </button>
      )}
      {settings.title !== "" && (
        <div style={{ fontWeight: 600, marginBottom: 4, fontSize: "var(--mantine-font-size-md)" }} data-toc-title>
          {settings.title}
        </div>
      )}
      {headings.length === 0 ? (
        <div style={{ color: "var(--mantine-color-dimmed)", fontSize: "var(--mantine-font-size-sm)" }}>
          {t("editor.tocEmpty")}
        </div>
      ) : (
        headings.map((heading) => (
          <Entry key={heading.id} heading={heading} number={numbers?.get(heading.id)} editor={editor} />
        ))
      )}
    </nav>
  );
}

function Entry({ heading, number, editor }: { heading: TocHeading; number?: string; editor: AnyEditor }) {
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
      {number && <span style={{ marginRight: "0.5em", fontVariantNumeric: "tabular-nums" }}>{number}</span>}
      {heading.text}
    </a>
  );
}
