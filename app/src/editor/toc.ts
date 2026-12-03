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

/**
 * A table of contents' settings, its block's props: how many layers it lists, whether its entries are numbered (1,
 * 1.1, 1.2, 2…), a title above it, and in a PDF, whether entries show their page numbers, with dots leading to them,
 * whether they're links, and whether the pages exported below the page are listed too.
 */
export interface TocSettings {
  depth: number;
  numbered: boolean;
  title: string;
  pdfPageNumbers: boolean;
  pdfLeaders: boolean;
  pdfLinks: boolean;
  pdfSubpages: boolean;
}

/** The block's props, as BlockNote declares them, each with its default. */
export const TOC_PROPS = {
  depth: { default: TOC_DEPTH },
  numbered: { default: false },
  title: { default: "" },
  pdfPageNumbers: { default: true },
  pdfLeaders: { default: true },
  pdfLinks: { default: true },
  pdfSubpages: { default: true },
} as const;

/** The longest title a table of contents has. */
export const TOC_TITLE_MAX = 200;

/** A table of contents' settings from its props, as stored: those missing or not valid are their defaults. */
export function tocSettings(props: Record<string, unknown>): TocSettings {
  const depth = Number(props.depth);
  const flag = (key: keyof typeof TOC_PROPS) =>
    typeof props[key] === "boolean" ? (props[key] as boolean) : (TOC_PROPS[key].default as boolean);
  return {
    depth: Number.isInteger(depth) && depth >= 1 && depth <= TOC_MAX_DEPTH ? depth : TOC_DEPTH,
    numbered: flag("numbered"),
    title: typeof props.title === "string" ? props.title.slice(0, TOC_TITLE_MAX) : "",
    pdfPageNumbers: flag("pdfPageNumbers"),
    pdfLeaders: flag("pdfLeaders"),
    pdfLinks: flag("pdfLinks"),
    pdfSubpages: flag("pdfSubpages"),
  };
}

/**
 * The numbers of a page's headings, by their blocks' ids, as a page that numbers its headings shows them and a
 * numbered table of contents lists them: "1", "1.1", "1.2", "2"… by their depths. A heading deeper than the one
 * before it by more than one level has a 0 for those between ("1.0.1"), as word processors do. Give it every heading
 * of the page (headingsOf with TOC_MAX_DEPTH), as the numbers count those a table of contents leaves out too.
 */
export function headingNumbers(headings: readonly TocHeading[]): Map<string, string> {
  const numbers = new Map<string, string>();
  const counters: number[] = [];
  for (const heading of headings) {
    counters.length = heading.depth + 1;
    for (let index = 0; index < heading.depth; index++) counters[index] ??= 0;
    counters[heading.depth] = (counters[heading.depth] ?? 0) + 1;
    numbers.set(heading.id, counters.join("."));
  }
  return numbers;
}
