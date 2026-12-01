import { tableOf } from "./tableContent";
import { isTrashed, listPages, type Page } from "./pages";
import type { LocalStore } from "./store";

/**
 * Search across the pages' titles and text, on the device, so it works offline: it reads the local store, and nothing
 * else. Every word of the query must be in the page, in its title or its text, whatever their case and accents. Pages
 * in the trash don't count. Pages whose title matches come first.
 */
export interface SearchResult {
  page: Page;
  /** Where the text matches: the first block that has a word, around it; null when only the title matches. */
  snippet: string | null;
}

/** At most this many results. */
export const SEARCH_LIMIT = 50;
/** How much text a snippet shows around the first word found. */
const SNIPPET_BEFORE = 40;
const SNIPPET_LENGTH = 160;

export async function searchPages(store: LocalStore, spaces: string[], query: string): Promise<SearchResult[]> {
  const words = normalize(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const results: (SearchResult & { score: number })[] = [];
  for (const space of spaces) {
    const pages = await listPages(store, space);
    const texts = new Map<string, string[]>();
    for (const block of await store.list(space, "block")) {
      const page = block.fields.page;
      if (typeof page !== "string" || block.fields.deleted === true) continue;
      const text = blockText(block.fields.content);
      if (text !== "") texts.set(page, [...(texts.get(page) ?? []), text]);
    }
    for (const page of pages) {
      if (isTrashed(pages, page.id)) continue;
      const title = normalize(page.title);
      const blocks = texts.get(page.id) ?? [];
      const all = `${title}\n${blocks.map(normalize).join("\n")}`;
      if (!words.every((word) => all.includes(word))) continue;
      const inTitle = words.filter((word) => title.includes(word)).length;
      const textMatch =
        inTitle === words.length ? null : blocks.find((text) => words.some((w) => normalize(text).includes(w)));
      results.push({
        page,
        snippet: textMatch !== undefined && textMatch !== null ? snippet(textMatch, words) : null,
        score: inTitle * 10 + (title === words.join(" ") ? 100 : 0),
      });
    }
  }
  return results
    .sort((a, b) => b.score - a.score || a.page.title.localeCompare(b.page.title))
    .slice(0, SEARCH_LIMIT)
    .map(({ page, snippet }) => ({ page, snippet }));
}

/** A block's text: its inline content's text, links' text included, one string. */
export function blockText(content: unknown): string {
  // A table's cells, one after the other.
  const table = tableOf(content);
  if (table) return table.rows.flatMap((row) => row.map(blockText)).join(" ");
  if (!Array.isArray(content)) return "";
  return content
    .map((item: unknown) => {
      if (typeof item !== "object" || item === null) return "";
      const { type, text, content: inner } = item as { type?: unknown; text?: unknown; content?: unknown };
      if (type === "text" && typeof text === "string") return text;
      if (type === "link") return blockText(inner);
      // A formula, by its LaTeX.
      if (type === "inlineMath") {
        const latex = (item as { props?: { latex?: unknown } }).props?.latex;
        return typeof latex === "string" ? latex : "";
      }
      return "";
    })
    .join("");
}

/** Lower case, without accents, for comparing: "Crème Brûlée" finds "creme brulee" and the other way round. */
export function normalize(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLocaleLowerCase();
}

/**
 * Some text around the first word found. Accents are removed by NFD without changing the length of most text, so the
 * place found in the normalized text is close enough in the original.
 */
function snippet(text: string, words: string[]): string {
  const normalized = normalize(text);
  const at = Math.min(...words.map((word) => normalized.indexOf(word)).filter((index) => index >= 0));
  const start = Math.max(0, Math.min(at, normalized.length) - SNIPPET_BEFORE);
  const piece = text.slice(start, start + SNIPPET_LENGTH).trim();
  return `${start > 0 ? "…" : ""}${piece}${start + SNIPPET_LENGTH < text.length ? "…" : ""}`;
}
