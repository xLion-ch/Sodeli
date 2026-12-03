/**
 * A table of contents' entries: a page's headings, in the order they come, those nested in other blocks (a toggle's)
 * included, each with its text and its depth below the shallowest heading of the page. As many layers as asked are
 * listed, counted from that shallowest one: 3 lists levels 1 to 3 of a page that has a level 1, 2 to 4 of one whose
 * shallowest heading is level 2. The editor's block (TableOfContents.tsx), the page's outline (Outline.tsx), the
 * Markdown export and the PDF export list the same.
 */
export interface TocHeading {
  /** The heading block's id. */
  id: string;
  level: number;
  /** 0 for the shallowest level listed, then 1, 2 and so on. */
  depth: number;
  text: string;
}

/** The layers a table of contents lists unless it says otherwise. */
export const TOC_DEPTH = 3;

/** The most layers there are: headings have six levels. */
export const TOC_MAX_DEPTH = 6;

interface HeadingLike {
  id: string;
  type: string;
  props: Record<string, unknown>;
  content?: unknown;
  children: HeadingLike[];
}

export function headingsOf(blocks: readonly HeadingLike[], depth: number = TOC_DEPTH): TocHeading[] {
  const found: Omit<TocHeading, "depth">[] = [];
  const walk = (list: readonly HeadingLike[]) => {
    for (const block of list) {
      if (block.type === "heading") {
        const level = Number(block.props.level) || 1;
        const text = textOf(block.content).trim();
        if (text !== "") found.push({ id: block.id, level, text });
      }
      walk(block.children);
    }
  };
  walk(blocks);
  const top = Math.min(...found.map((heading) => heading.level));
  return found
    .map((heading) => ({ ...heading, depth: heading.level - top }))
    .filter((heading) => heading.depth < depth);
}

/** Inline content's plain text: links' text included, links to pages (which show their titles) left out. */
export function textOf(content: unknown): string {
  if (!Array.isArray(content)) return "";
  return content
    .map((item: { type?: unknown; text?: unknown; content?: unknown }) =>
      item?.type === "link" ? textOf(item.content) : typeof item?.text === "string" ? item.text : "",
    )
    .join("");
}

/**
 * The anchors GitHub gives a Markdown file's headings, as it renders it: lowercased, without punctuation, spaces as
 * hyphens, and "-1", "-2" after a repeated one. Call it for every heading in the file, in order, the title included.
 */
export function anchorMaker(): (text: string) => string {
  const used = new Map<string, number>();
  return (text) => {
    const base = text
      .trim()
      .toLowerCase()
      .replace(/[^\p{L}\p{M}\p{N}\p{Pc} -]/gu, "")
      .replace(/ /g, "-");
    const count = used.get(base) ?? 0;
    used.set(base, count + 1);
    return count === 0 ? base : `${base}-${count}`;
  };
}
