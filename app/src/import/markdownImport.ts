import { mapTableCells } from "../store/tableContent";
import type { EditorBlock } from "../store/blocks";
import { DUE_IN_TEXT, dueFromText } from "../store/due";
import { newId } from "../store/ids";

/**
 * Markdown into pages, the export's mapping in reverse (export/markdown.ts, export/files.ts): files and folders become
 * pages with subpages, a page's first heading its title and icon, relative links to imported files links to their
 * pages, quotes that start with a callout's emoji callouts, <details> toggles, and "$…$" and "$$" formulas. The blocks themselves come from a
 * parser, BlockNote's in the app.
 */
export type ParseMarkdown = (markdown: string) => EditorBlock[];

export interface ImportedPage {
  /** The file's path, or the folder's, which links to the page name. */
  path: string;
  title: string;
  icon: string | null;
  /** The page's Markdown, without its title; null for a folder without a page of its own. */
  markdown: string | null;
  children: ImportedPage[];
}

/** Markdown files, as their extension says. */
export function isMarkdown(path: string): boolean {
  return /\.(md|markdown)$/i.test(path);
}

/** Hidden files and folders (".DS_Store", ".git/…") and macOS's extras in ZIPs, which an import leaves out. */
export function isHidden(path: string): boolean {
  return (
    path.split("/").some((part) => part.startsWith(".") && part !== "." && part !== "..") ||
    /^__MACOSX(\/|$)/.test(path)
  );
}

/**
 * Pages from files by their paths. A folder is a page: its own page is the file in it named as it is (Sodeli's
 * export), or the file beside it named so (others'), and the other files and folders in it are its subpages, by name.
 * `others` are the paths of the other files imported (pictures, PDFs…): they aren't imported, but their folders are,
 * as pages without content, so that a folder's structure stays as it was.
 */
export function pagesFromFiles(files: { path: string; text: string }[], others: string[] = []): ImportedPage[] {
  const markdown = files
    .map((file) => ({ ...file, path: normalize(file.path) }))
    .filter((file) => isMarkdown(file.path) && !isHidden(file.path));
  const byPath = new Map(markdown.map((file) => [file.path, file.text]));
  const folders = new Set<string>();
  for (const path of [
    ...markdown.map((file) => file.path),
    ...others.map(normalize).filter((path) => !isHidden(path)),
  ]) {
    const parts = path.split("/");
    for (let i = 1; i < parts.length; i++) folders.add(parts.slice(0, i).join("/"));
  }

  const own = (folder: string): string | null => {
    const name = folder.split("/").pop()!;
    const inside = [...byPath.keys()].find((path) => dirname(path) === folder && sameName(stem(path), name));
    if (inside) return inside;
    const beside = [...byPath.keys()].find((path) => dirname(path) === dirname(folder) && sameName(stem(path), name));
    return beside ?? null;
  };
  const owned = new Set([...folders].map(own).filter((path): path is string => path !== null));

  const build = (folder: string): ImportedPage[] => {
    const subfolders = [...folders].filter((path) => dirname(path) === folder).map((path) => fromFolder(path));
    const leaves = [...byPath.keys()]
      .filter((path) => dirname(path) === folder && !owned.has(path))
      .map((path) => page(path, byPath.get(path)!, []));
    return [...subfolders, ...leaves].sort((a, b) =>
      a.title.localeCompare(b.title, undefined, { numeric: true, sensitivity: "base" }),
    );
  };
  const fromFolder = (folder: string): ImportedPage => {
    const file = own(folder);
    const children = build(folder);
    if (file) return { ...page(file, byPath.get(file)!, children), path: file };
    return { path: folder, title: folder.split("/").pop()!, icon: null, markdown: null, children };
  };
  return build("");
}

function page(path: string, text: string, children: ImportedPage[]): ImportedPage {
  const { title, icon, rest } = titleOf(text, stem(path));
  return { path, title, icon, markdown: rest, children };
}

/** A page's title from its first line's heading, with an emoji before it as its icon, else from its file's name. */
export function titleOf(text: string, fallback: string): { title: string; icon: string | null; rest: string } {
  const normalized = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const match = /^\s*# +(.*?) *#* *(?:\n|$)/.exec(normalized);
  if (!match) return { title: fallback, icon: null, rest: normalized };
  const heading = unescapeMarkdown(match[1]!);
  const emoji = /^(\p{Extended_Pictographic}(?:️|‍\p{Extended_Pictographic}|\p{Emoji_Modifier})*) +(.*)$/u.exec(heading);
  return {
    title: emoji ? emoji[2]! : heading,
    icon: emoji ? emoji[1]! : null,
    rest: normalized.slice(match[0].length).replace(/^\n+/, ""),
  };
}

/** A callout's emoji at the start of a quote, as the export writes it, and its kind. */
const CALLOUTS: [string, string][] = [
  ["ℹ️", "info"],
  ["💡", "tip"],
  ["✅", "success"],
  ["⚠️", "warning"],
];

/**
 * A page's Markdown as blocks: <details> become toggles (and a summary in <strong> a heading that toggles), quotes
 * that start with a callout's emoji callouts, and links to imported files links to their pages.
 */
export function markdownToBlocks(
  markdown: string,
  parse: ParseMarkdown,
  linkTarget: (href: string) => string | null,
): EditorBlock[] {
  const blocks: EditorBlock[] = [];
  const lines = markdown.split("\n");
  let plain: string[] = [];
  const flush = () => {
    const text = plain.join("\n").trim();
    if (text !== "") blocks.push(...parse(markFormulas(text)));
    plain = [];
  };
  let fence: string | null = null;
  for (let i = 0; i < lines.length; i++) {
    const opens = /^\s{0,3}(`{3,}|~{3,})/.exec(lines[i]!)?.[1];
    if (fence !== null || opens) {
      if (fence === null) fence = opens!;
      else if (opens && opens[0] === fence[0] && opens.length >= fence.length) fence = null;
      plain.push(lines[i]!);
      continue;
    }
    // A formula block: "$$" on lines of their own around it, or "$$…$$" on one line.
    const trimmed = lines[i]!.trim();
    const oneLine = /^\$\$(.+)\$\$$/.exec(trimmed);
    if (oneLine || trimmed === "$$") {
      let end = i;
      let latex = oneLine?.[1] ?? "";
      if (!oneLine) {
        end = lines.findIndex((line, index) => index > i && line.trim() === "$$");
        if (end === -1) {
          plain.push(lines[i]!);
          continue;
        }
        latex = lines.slice(i + 1, end).join("\n");
      }
      flush();
      blocks.push({ id: newId(), type: "math", props: { latex: latex.trim() }, content: undefined, children: [] });
      i = end;
      continue;
    }
    const summary =
      lines[i]!.trim() === "<details>" ? /^\s*<summary>(.*)<\/summary>\s*$/.exec(lines[i + 1] ?? "") : null;
    if (!summary) {
      plain.push(lines[i]!);
      continue;
    }
    // The body runs to the </details> that closes this one.
    let depth = 1;
    let end = i + 2;
    for (; end < lines.length; end++) {
      if (lines[end]!.trim() === "<details>") depth++;
      if (lines[end]!.trim() === "</details>" && --depth === 0) break;
    }
    flush();
    const children = markdownToBlocks(lines.slice(i + 2, end).join("\n"), parse, linkTarget);
    const strong = /^<strong>(.*)<\/strong>$/.exec(summary[1]!.trim());
    const text = [{ type: "text", text: unescapeHtml(strong ? strong[1]! : summary[1]!), styles: {} }];
    blocks.push(
      strong
        ? { id: newId(), type: "heading", props: { level: 2, isToggleable: true }, content: text, children }
        : { id: newId(), type: "toggleListItem", props: {}, content: text, children },
    );
    i = end;
  }
  flush();
  return blocks.map((block) => mapBlock(block, linkTarget));
}

function mapBlock(block: EditorBlock, linkTarget: (href: string) => string | null): EditorBlock {
  let mapped: EditorBlock = {
    ...block,
    content: mapInline(block.content, linkTarget),
    children: block.children.map((child) => mapBlock(child, linkTarget)),
  };
  if (mapped.type === "quote" && Array.isArray(mapped.content)) {
    const [first, ...rest] = mapped.content as { type?: string; text?: string }[];
    const callout = CALLOUTS.find(([emoji]) => first?.type === "text" && first.text?.startsWith(`${emoji} `));
    if (callout) {
      const text = first!.text!.slice(callout[0].length + 1);
      mapped = {
        ...mapped,
        type: "callout",
        props: { variant: callout[1] },
        content: text === "" ? rest : [{ ...first, text }, ...rest],
      };
    }
  }
  return mapped;
}

/** Links to imported files as links to their pages, and due dates ("📅 2026-12-05") as due dates. */
function mapInline(content: unknown, linkTarget: (href: string) => string | null): unknown {
  if (!Array.isArray(content)) return mapTableCells(content, (cell) => mapInline(cell, linkTarget) as unknown[]);
  return content.flatMap((item: { type?: unknown; href?: unknown; text?: unknown }) => {
    if (item?.type === "text" && typeof item.text === "string")
      return withFormulas(item as { text: string }).flatMap((piece) =>
        (piece as { type?: unknown }).type === "text" ? withDueDates(piece as { text: string }) : [piece],
      );
    if (item?.type !== "link" || typeof item.href !== "string") return [item];
    const page = linkTarget(item.href);
    return [page === null ? item : { type: "pageLink", props: { page } }];
  });
}

/**
 * Formulas in Markdown, "$…$" as the export writes them, outside code: marked before BlockNote's parser reads the
 * Markdown, which knows no math, as their LaTeX in hex between two characters of Unicode's private use, which no
 * Markdown means anything by; the parsed text's marks become formulas again (withFormulas).
 */
const FORMULA = /(^|[^\\$\w])\$([^\s$](?:[^$]*?[^\s$\\])?)\$(?![\w$])/g;
const MARKED_FORMULA = /\uE000([0-9a-f]*)\uE001/g;

export function markFormulas(markdown: string): string {
  let fence: string | null = null;
  return markdown
    .split("\n")
    .map((line) => {
      const opens = /^\s{0,3}(`{3,}|~{3,})/.exec(line)?.[1];
      if (fence !== null) {
        if (opens && opens[0] === fence[0] && opens.length >= fence.length) fence = null;
        return line;
      }
      if (opens) {
        fence = opens;
        return line;
      }
      // Code spans stay as they are.
      return line
        .split(/(`+[^`]*`+)/)
        .map((part) =>
          part.startsWith("`")
            ? part
            : part.replace(FORMULA, (_match, before: string, latex: string) => `${before}\uE000${hex(latex)}\uE001`),
        )
        .join("");
    })
    .join("\n");
}

function hex(text: string): string {
  return [...new TextEncoder().encode(text)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function unhex(text: string): string {
  return new TextDecoder().decode(new Uint8Array((text.match(/../g) ?? []).map((pair) => parseInt(pair, 16))));
}

/** A text's marked formulas (markFormulas) as formulas between its pieces. */
function withFormulas(item: { text: string }): unknown[] {
  const pieces: unknown[] = [];
  let at = 0;
  for (const match of item.text.matchAll(MARKED_FORMULA)) {
    if (match.index > at) pieces.push({ ...item, text: item.text.slice(at, match.index) });
    pieces.push({ type: "inlineMath", props: { latex: unhex(match[1]!) } });
    at = match.index + match[0].length;
  }
  if (at < item.text.length || pieces.length === 0) pieces.push({ ...item, text: item.text.slice(at) });
  return pieces;
}

/** A text's due dates as chips between its pieces. */
function withDueDates(item: { text: string }): unknown[] {
  const pieces: unknown[] = [];
  let rest = item.text;
  for (let match = DUE_IN_TEXT.exec(rest); match; match = DUE_IN_TEXT.exec(rest)) {
    const date = dueFromText(match[1]!, match[2]);
    if (date === null) break;
    if (match.index > 0) pieces.push({ ...item, text: rest.slice(0, match.index) });
    pieces.push({ type: "dueDate", props: { date } });
    rest = rest.slice(match.index + match[0].length);
  }
  if (rest !== "" || pieces.length === 0) pieces.push({ ...item, text: rest });
  return pieces;
}

/** The path a relative link from a file leads to, or null for a link elsewhere (a web address, an anchor). */
export function resolveLink(from: string, href: string): string | null {
  if (/^[a-z][a-z0-9+.-]*:/i.test(href) || href.startsWith("#") || href.startsWith("/")) return null;
  let path: string;
  try {
    path = decodeURIComponent(href.replace(/^<|>$/g, "").split("#")[0]!);
  } catch {
    return null;
  }
  const parts = dirname(from) === "" ? [] : dirname(from).split("/");
  for (const part of path.split("/")) {
    if (part === "..") parts.pop();
    else if (part !== "." && part !== "") parts.push(part);
  }
  return parts.join("/");
}

function normalize(path: string): string {
  return path.replace(/^\.?\/+/, "");
}

function dirname(path: string): string {
  const at = path.lastIndexOf("/");
  return at === -1 ? "" : path.slice(0, at);
}

function stem(path: string): string {
  return path
    .split("/")
    .pop()!
    .replace(/\.(md|markdown)$/i, "");
}

function sameName(a: string, b: string): boolean {
  return a.localeCompare(b, undefined, { sensitivity: "base" }) === 0;
}

function unescapeMarkdown(text: string): string {
  return text.replace(/\\([\\`*_[\]<>~|#+\-.)!{}()])/g, "$1");
}

function unescapeHtml(text: string): string {
  return text
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&");
}
