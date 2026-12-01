/**
 * A table of contents' entries: a page's headings of levels 1 to 3, in the order they come, those nested in other
 * blocks (a toggle's) included, each with its text and its depth below the shallowest one listed. The editor's block
 * (TableOfContents.tsx), the Markdown export and the PDF export list the same.
 */
export interface TocHeading {
  /** The heading block's id. */
  id: string;
  level: number;
  /** 0 for the shallowest level listed, then 1 and 2. */
  depth: number;
  text: string;
}

/** The deepest heading a table of contents lists. */
export const TOC_MAX_LEVEL = 3;

interface HeadingLike {
  id: string;
  type: string;
  props: Record<string, unknown>;
  content?: unknown;
  children: HeadingLike[];
}

export function headingsOf(blocks: readonly HeadingLike[]): TocHeading[] {
  const found: Omit<TocHeading, "depth">[] = [];
  const walk = (list: readonly HeadingLike[]) => {
    for (const block of list) {
      if (block.type === "heading") {
        const level = Number(block.props.level) || 1;
        const text = textOf(block.content).trim();
        if (level <= TOC_MAX_LEVEL && text !== "") found.push({ id: block.id, level, text });
      }
      walk(block.children);
    }
  };
  walk(blocks);
  const top = Math.min(...found.map((heading) => heading.level));
  return found.map((heading) => ({ ...heading, depth: heading.level - top }));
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
