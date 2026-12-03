import type { EditorBlock } from "../store/blocks";
import { DUE, dueToMarkdown } from "../store/due";
import { INLINE_IMAGE, inlineImageOf } from "../store/inlineImages";
import { tableOf } from "../store/tableContent";
import type { Snapshot } from "../store/versions";
import { emojiOf } from "../components/pageIcons";
import { anchorMaker, headingNumbers, headingsOf, TOC_MAX_DEPTH, textOf, tocSettings } from "../editor/toc";

/**
 * A page as Markdown: CommonMark with GitHub's extensions (to-do lists, strikethrough, tables), so that it opens anywhere. Its
 * title is the first heading; then its blocks, each as Markdown has it. Underline and colours have no Markdown and are
 * left out.
 */
export interface MarkdownOptions {
  /** Where a link to another page leads: a relative path to its file, or null when it isn't exported. */
  linkTo: (page: string) => string | null;
  /** A linked page's title, for the link's text. */
  titleOf: (page: string) => string;
  /**
   * Where a file in the page leads, by its block's URL and name ("" for a block without one): a relative
   * path to the file beside the page's. Without it, or when it answers null, a file is linked by its name.
   */
  fileTo?: (url: string, name: string) => string | null;
  /** A database's rows, as a table under its title: each row's title, linked to its page, then its cells. */
  table?: MarkdownTable;
  /** A database row's properties, by name, as a list under its title. */
  properties?: [string, string][];
  /**
   * What a table of contents lists: every heading of the page, each linked to its anchor where it has one (a toggle's
   * heading is HTML, without one); a table of contents lists those of as many layers as its settings say.
   * pageToMarkdown finds them; without them, a table of contents is left out.
   */
  toc?: { id: string; text: string; depth: number; anchor: string | null }[];
  /** The headings' numbers (toc.ts's headingNumbers), which pageToMarkdown finds, for a numbered table of contents. */
  numbers?: Map<string, string>;
  /** Whether the page numbers its headings: then they start with their numbers. */
  numberHeadings?: boolean;
}

export interface MarkdownTable {
  /** The columns' names, the titles' first. */
  columns: string[];
  rows: { page: string; title: string; cells: string[] }[];
}

export function pageToMarkdown(page: Snapshot, options: MarkdownOptions, untitled = "Untitled"): string {
  const title = page.title.trim() === "" ? untitled : page.title;
  // An emoji goes before the title; Markdown has nothing for one of the app's icons.
  const emoji = emojiOf(page.icon);
  const heading = `# ${emoji ? `${emoji} ` : ""}${escape(title)}`;
  const numbers = headingNumbers(headingsOf(page.blocks, TOC_MAX_DEPTH));
  const numberHeadings = page.numberHeadings === true;
  options = {
    ...options,
    numbers,
    numberHeadings,
    toc: options.toc ?? tocOf(page, `${emoji ? `${emoji} ` : ""}${title}`, numberHeadings ? numbers : null),
  };
  const body = [
    options.properties?.length ? propertiesToMarkdown(options.properties) : "",
    options.table ? tableToMarkdown(options.table, options) : "",
    blocksToMarkdown(page.blocks, options),
  ]
    .filter((part) => part !== "")
    .join("\n\n");
  return body === "" ? `${heading}\n` : `${heading}\n\n${body}\n`;
}

/**
 * The page's headings for a table of contents, with GitHub's anchors, which the title's heading counts in, and the
 * headings' numbers, where they start with them.
 */
function tocOf(
  page: Snapshot,
  title: string,
  numbers: Map<string, string> | null,
): NonNullable<MarkdownOptions["toc"]> {
  const anchor = anchorMaker();
  anchor(title);
  const anchors = new Map<string, string>();
  const walk = (blocks: EditorBlock[]) => {
    for (const block of blocks) {
      if (block.type === "heading" && block.props.isToggleable !== true) {
        const number = numbers?.get(block.id);
        anchors.set(block.id, anchor(`${number ? `${number} ` : ""}${textOf(block.content)}`));
      }
      walk(block.children);
    }
  };
  walk(page.blocks);
  return headingsOf(page.blocks, TOC_MAX_DEPTH).map(({ id, text, depth }) => ({
    id,
    text,
    depth,
    anchor: anchors.get(id) ?? null,
  }));
}

/** A row's properties: one item each, its name in bold. */
function propertiesToMarkdown(properties: [string, string][]): string {
  return properties.map(([name, value]) => `- **${cell(name)}:** ${cell(value)}`).join("\n");
}

/** A database's rows as a GitHub table, the titles linked to the rows' pages where they're exported. */
function tableToMarkdown(table: MarkdownTable, options: MarkdownOptions): string {
  const line = (cells: string[]) => `| ${cells.join(" | ")} |`;
  return [
    line(table.columns.map((name) => cell(name) || " ")),
    line(table.columns.map(() => "---")),
    ...table.rows.map((row) => {
      const path = options.linkTo(row.page);
      const title = cell(row.title);
      return line([path === null ? title : `[${title}](${destination(path)})`, ...row.cells.map(cell)]);
    }),
  ].join("\n");
}

/** A table block's cell, on one line: its line breaks as HTML's, which GitHub's tables take. */
function tableCellToMarkdown(content: unknown, options: MarkdownOptions): string {
  return inlineToMarkdown(content, options).replace(/\\\n/g, "<br>").replace(/\n/g, " ");
}

/** Text in a table's cell: on one line, escaped (a "|" included). */
function cell(text: string): string {
  return escape(text.replace(/\s*\n\s*/g, " "));
}

/** Blocks as Markdown, separated by blank lines, except the items of one list. */
export function blocksToMarkdown(blocks: EditorBlock[], options: MarkdownOptions): string {
  const parts: string[] = [];
  let previous: string | null = null;
  let number = 0;
  for (const block of blocks) {
    number = block.type === "numberedListItem" ? (previous === "numberedListItem" ? number + 1 : start(block)) : 0;
    const markdown = blockToMarkdown(block, options, number);
    if (markdown === null) {
      previous = null;
      continue;
    }
    // Items of the same list stay together, so that it's one tight list.
    const sameList =
      previous !== null && LISTS.has(previous) && LISTS.has(block.type) && listKind(previous) === listKind(block.type);
    parts.push(parts.length === 0 ? markdown : `${sameList ? "\n" : "\n\n"}${markdown}`);
    previous = block.type;
  }
  return parts.join("");
}

const LISTS = new Set(["bulletListItem", "numberedListItem", "checkListItem"]);

/** Bullets and to-dos make one kind of list ("- "), numbers another. */
function listKind(type: string): string {
  return type === "numberedListItem" ? "numbered" : "bullet";
}

function start(block: EditorBlock): number {
  const value = block.props.start;
  return typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : 1;
}

/** One block with its children, or null for one that shows nothing (an empty paragraph). */
function blockToMarkdown(block: EditorBlock, options: MarkdownOptions, number: number): string | null {
  // Spaces at the ends of lines mean nothing in Markdown, or a line break where there are two.
  const text = inlineToMarkdown(block.content, options).replace(/[ \t]+$/gm, "");
  const children = blocksToMarkdown(block.children, options);
  switch (block.type) {
    case "heading": {
      const number = options.numberHeadings ? options.numbers?.get(block.id) : undefined;
      if (block.props.isToggleable === true)
        return details(`<strong>${number ? `${number} ` : ""}${html(block.content)}</strong>`, children);
      const level = Math.min(Math.max(Number(block.props.level) || 1, 1), 6);
      return withChildren(`${"#".repeat(level)} ${number ? `${number} ` : ""}${text}`, children);
    }
    case "toggleListItem":
      return details(html(block.content), children);
    case "callout": {
      const emoji = CALLOUT_EMOJI[String(block.props.variant)] ?? CALLOUT_EMOJI.info;
      return prefixLines(withChildren(`${emoji} ${text}`, children), "> ");
    }
    case "bulletListItem":
      return listItem("- ", text, children);
    case "numberedListItem":
      return listItem(`${number}. `, text, children);
    case "checkListItem":
      return listItem(block.props.checked === true ? "- [x] " : "- [ ] ", text, children);
    case "quote":
      return prefixLines(withChildren(text, children), "> ");
    case "codeBlock":
      return codeBlock(plainText(block.content), typeof block.props.language === "string" ? block.props.language : "");
    case "divider":
      return withChildren("---", children);
    case "pageBreak":
      // Markdown has no sheets: only for a PDF (pdf.ts).
      return children === "" ? null : children;
    case "image":
    case "video":
    case "audio":
    case "file": {
      const file = fileToMarkdown(block, options);
      return file === null ? (children === "" ? null : children) : withChildren(file, children);
    }
    case "toc": {
      // A list of the page's headings, linked to their anchors, nested by level, under its title if it has one.
      const settings = tocSettings(block.props);
      const numbered = settings.numbered || options.numberHeadings;
      const list = (options.toc ?? [])
        .filter(({ depth }) => depth < settings.depth)
        .map(({ id, text, depth, anchor }) => {
          const number = numbered ? options.numbers?.get(id) : undefined;
          const label = escape(`${number ? `${number} ` : ""}${text}`);
          return `${"  ".repeat(depth)}- ${anchor === null ? label : `[${label}](#${anchor})`}`;
        });
      if (list.length === 0) return children === "" ? null : children;
      const title = settings.title.trim() === "" ? "" : `**${escape(settings.title.trim())}**\n\n`;
      return withChildren(`${title}${list.join("\n")}`, children);
    }
    case "math": {
      // A formula on a line of its own, as Markdown with math writes it: between lines of "$$".
      const latex = typeof block.props.latex === "string" ? block.props.latex.trim() : "";
      if (latex === "") return children === "" ? null : children;
      return withChildren(`$$\n${latex}\n$$`, children);
    }
    case "table": {
      // A GitHub table, its first row the header, which GitHub's tables always have.
      const table = tableOf(block.content);
      const width = Math.max(0, ...(table?.rows.map((row) => row.length) ?? []));
      if (!table || width === 0) return children === "" ? null : children;
      const line = (cells: string[]) => `| ${cells.join(" | ")} |`;
      const row = (cells: unknown[][]) =>
        line(Array.from({ length: width }, (_, index) => tableCellToMarkdown(cells[index], options) || " "));
      const [head, ...body] = table.rows;
      return withChildren([row(head!), line(Array(width).fill("---")), ...body.map(row)].join("\n"), children);
    }
    case "linkToPage": {
      // A link to a page, on a line of its own.
      const page = block.props.page;
      if (typeof page !== "string" || page === "") return children === "" ? null : children;
      const label = escape(options.titleOf(page));
      const path = options.linkTo(page);
      return withChildren(path === null ? label : `[${label}](${destination(path)})`, children);
    }
    case "database": {
      // An inline database, as a link to its own file, which holds its rows (exportPages.ts).
      const database = block.props.database;
      if (typeof database !== "string" || database === "") return children === "" ? null : children;
      const label = escape(options.titleOf(database));
      const path = options.linkTo(database);
      return withChildren(path === null ? label : `[${label}](${destination(path)})`, children);
    }
    default: {
      // A paragraph, or a block Markdown doesn't have, as its text.
      if (text === "" && children === "") return null;
      return withChildren(text, children);
    }
  }
}

/**
 * A file's block: an image as an image, its caption as its text, and any other file as a link, its caption below, each
 * to the file beside the page's (`fileTo`), or by its name. Null for a block whose file wasn't picked yet.
 */
function fileToMarkdown(block: EditorBlock, options: MarkdownOptions): string | null {
  const url = block.props.url;
  if (typeof url !== "string" || url === "") return null;
  const name = typeof block.props.name === "string" && block.props.name.trim() !== "" ? block.props.name : "file";
  const caption = typeof block.props.caption === "string" ? block.props.caption.trim() : "";
  const own = typeof block.props.name === "string" ? block.props.name.trim() : "";
  const target = destination(options.fileTo?.(url, own) ?? encodeURI(name));
  if (block.type === "image") return `![${escape(caption || name)}](${target})`;
  return `[${escape(name)}](${target})${caption === "" ? "" : `\n\n${escape(caption)}`}`;
}

/** A callout's kind, as the emoji its quote starts with. */
const CALLOUT_EMOJI: Record<string, string> = { info: "ℹ️", tip: "💡", success: "✅", warning: "⚠️" };

/**
 * A toggle, which Markdown doesn't have, as HTML's: GitHub and most viewers show it folded, others show it all. The
 * children are Markdown again after a blank line.
 */
function details(summary: string, children: string): string {
  return `<details>\n<summary>${summary}</summary>${children === "" ? "" : `\n\n${children}\n`}\n</details>`;
}

/** A block's text as HTML, for a toggle's summary, where Markdown isn't read: escaped, without styles. */
function html(content: unknown): string {
  return plainInline(content).replace(
    /[&<>"]/g,
    (char) => `&${{ "&": "amp", "<": "lt", ">": "gt", '"': "quot" }[char]};`,
  );
}

/** Children of a block that Markdown can't nest under it follow it. */
function withChildren(markdown: string, children: string): string {
  if (children === "") return markdown;
  return markdown === "" ? children : `${markdown}\n\n${children}`;
}

/** A list item, its children indented under it. */
function listItem(marker: string, text: string, children: string): string {
  const indent = " ".repeat(marker.startsWith("- [") ? 2 : marker.length);
  const first = `${marker}${text}`.trimEnd();
  if (children === "") return indentRest(first, indent);
  return `${indentRest(first, indent)}\n${prefixLines(children, indent)}`;
}

/** Indents every line but the first: a list item's text over several lines. */
function indentRest(markdown: string, indent: string): string {
  return markdown.replace(/\n/g, `\n${indent}`);
}

function prefixLines(markdown: string, prefix: string): string {
  return markdown
    .split("\n")
    .map((line) => (line === "" ? prefix.trimEnd() : `${prefix}${line}`))
    .join("\n");
}

/** A fenced code block, its fence longer than any run of backticks in the code. */
function codeBlock(code: string, language: string): string {
  const longest = Math.max(0, ...(code.match(/`+/g) ?? []).map((run) => run.length));
  const fence = "`".repeat(Math.max(3, longest + 1));
  const info = language === "text" ? "" : language.replace(/[`\s]/g, "");
  return `${fence}${info}\n${code}\n${fence}`;
}

/** Inline content as Markdown: styled text, links, links to pages, formulas, images and due dates. */
export function inlineToMarkdown(content: unknown, options: MarkdownOptions): string {
  if (!Array.isArray(content)) return "";
  return content
    .map((item: unknown) => {
      if (typeof item !== "object" || item === null) return "";
      const node = item as { type?: unknown; text?: unknown; styles?: unknown; href?: unknown; content?: unknown };
      if (node.type === "text" && typeof node.text === "string") {
        return styled(node.text, (node.styles ?? {}) as Record<string, unknown>);
      }
      if (node.type === "link" && typeof node.href === "string") {
        const label = inlineToMarkdown(node.content, options) || escape(node.href);
        return `[${label}](${destination(node.href)})`;
      }
      if (node.type === "pageLink") {
        const page = (node as { props?: { page?: unknown } }).props?.page;
        if (typeof page !== "string") return "";
        const label = escape(options.titleOf(page));
        const path = options.linkTo(page);
        return path === null ? label : `[${label}](${destination(path)})`;
      }
      if (node.type === "inlineMath") {
        // A formula, as Markdown with math writes it (GitHub, Obsidian, pandoc): "$…$".
        const latex = (node as { props?: { latex?: unknown } }).props?.latex;
        return typeof latex === "string" && latex.trim() !== "" ? `$${latex.trim()}$` : "";
      }
      if (node.type === INLINE_IMAGE) {
        // An image in the text, as one in Markdown: beside the page's file, as an image block's is.
        const image = inlineImageOf((node as { props?: unknown }).props);
        if (!image) return "";
        const name = image.name.trim();
        return `![${escape(name || "image")}](${destination(options.fileTo?.(image.url, name) ?? encodeURI(name || "image"))})`;
      }
      if (node.type === "dueDate") {
        // A task's due date, as tasks in Markdown write it: "📅 2026-12-05".
        const date = (node as { props?: { date?: unknown } }).props?.date;
        return typeof date === "string" && DUE.test(date) ? dueToMarkdown(date) : "";
      }
      return "";
    })
    .join("");
}

/** Text with its styles: bold, italic, strikethrough, code. Spaces at its ends stay outside the markers. */
function styled(text: string, styles: Record<string, unknown>): string {
  if (text === "") return "";
  if (styles.code === true) return inlineCode(text);
  const [, before, middle, after] = /^(\s*)([\s\S]*?)(\s*)$/.exec(text)!;
  if (middle === "") return text;
  let markdown = escape(middle!).replace(/\n/g, "\\\n");
  if (styles.strike === true) markdown = `~~${markdown}~~`;
  if (styles.italic === true) markdown = `*${markdown}*`;
  if (styles.bold === true) markdown = `**${markdown}**`;
  return `${before}${markdown}${after}`;
}

function inlineCode(text: string): string {
  const longest = Math.max(0, ...(text.match(/`+/g) ?? []).map((run) => run.length));
  const ticks = "`".repeat(longest + 1);
  const pad = text.startsWith("`") || text.endsWith("`") ? " " : "";
  return `${ticks}${pad}${text}${pad}${ticks}`;
}

/** A link's destination, in angle brackets when it has spaces or parentheses. */
function destination(href: string): string {
  return /[\s()<>]/.test(href) ? `<${href.replace(/[<>]/g, encodeURIComponent)}>` : href;
}

/**
 * Text that reads as itself in Markdown: its punctuation that could start markup escaped (a formula's "$" too), and what would start a
 * block at the start of a line (a heading, a list, a quote) too.
 */
export function escape(text: string): string {
  return text
    .replace(/[\\`*_[\]<>~|$]/g, "\\$&")
    .replace(/^(\s*)(#{1,6}|[+-]|\d+[.)])(?=\s|$)/gm, (_match, space: string, marker: string) =>
      /^\d/.test(marker) ? `${space}${marker.slice(0, -1)}\\${marker.slice(-1)}` : `${space}\\${marker}`,
    );
}

/** A block's text without any styles: a code block's code. */
function plainText(content: unknown): string {
  if (!Array.isArray(content)) return "";
  return content.map((item: { text?: unknown }) => (typeof item?.text === "string" ? item.text : "")).join("");
}

/** A block's text without styles, links' text included: a toggle's summary. */
function plainInline(content: unknown): string {
  if (!Array.isArray(content)) return "";
  return content
    .map((item: { type?: unknown; text?: unknown; content?: unknown }) =>
      item?.type === "link" ? plainInline(item.content) : typeof item?.text === "string" ? item.text : "",
    )
    .join("");
}
