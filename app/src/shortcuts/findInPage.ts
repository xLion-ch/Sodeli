/**
 * Find in the page (FindBar.tsx), done by the page itself rather than by Chromium's findInPage, which takes the focus
 * from the field at every match: the matches in the text of an element, as ranges, shown by the CSS Custom Highlight
 * API (find.css), which changes neither the elements nor the focus. Matching ignores case and accents, as browsers'
 * own do. Text in form fields (a page's title) isn't searched, as a range can't reach into one.
 */

/** The highlights' names, as find.css styles them. */
export const MATCHES = "sodeli-find";
export const ACTIVE = "sodeli-find-active";

/** The longest text searched for. */
export const FIND_MAX = 1000;

/**
 * Text folded for matching, each character to one of the same length, so that an offset in the folded text is one in
 * the text: lowercase, without accents, any space a plain one.
 */
export function fold(text: string): string {
  let folded = "";
  for (const char of text) {
    if (/\s/.test(char)) {
      folded += " ".repeat(char.length);
      continue;
    }
    const bare = char.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
    const lower = char.toLowerCase();
    folded += bare.length === char.length ? bare : lower.length === char.length ? lower : char;
  }
  return folded;
}

/** Where `needle` is in `haystack`, both folded: each match's start, not overlapping. */
export function matchOffsets(haystack: string, needle: string): number[] {
  const offsets: number[] = [];
  if (needle === "") return offsets;
  for (let at = haystack.indexOf(needle); at !== -1; at = haystack.indexOf(needle, at + needle.length)) {
    offsets.push(at);
  }
  return offsets;
}

// Elements within a line of text: those between two text nodes don't part them.
const INLINE = new Set([
  "A",
  "ABBR",
  "B",
  "BDI",
  "BDO",
  "CITE",
  "CODE",
  "DEL",
  "DFN",
  "EM",
  "I",
  "INS",
  "KBD",
  "LABEL",
  "MARK",
  "Q",
  "S",
  "SAMP",
  "SMALL",
  "SPAN",
  "STRONG",
  "SUB",
  "SUP",
  "TIME",
  "U",
  "VAR",
]);
const SKIPPED = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "TEXTAREA", "INPUT", "SELECT", "OPTION", "TEMPLATE"]);

/** The matches of `text` in what `root` shows, in the order they come. */
export function findRanges(root: Element, text: string): Range[] {
  const needle = fold(text);
  if (needle.trim() === "") return [];
  // The text nodes shown, joined; a line break between those in different blocks, which a search never matches.
  const nodes: { node: Text; start: number }[] = [];
  let joined = "";
  let lastLine: Element | null = null;
  const shown = new Map<Element, boolean>();
  const isShown = (element: Element) => {
    let result = shown.get(element);
    if (result === undefined) {
      result = element.checkVisibility({ opacityProperty: true, visibilityProperty: true });
      shown.set(element, result);
    }
    return result;
  };
  const walker = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
    const parent = node.parentElement;
    if (!parent || node.data === "" || SKIPPED.has(parent.tagName) || !isShown(parent)) continue;
    let line: Element = parent;
    while (INLINE.has(line.tagName) && line.parentElement && line !== root) line = line.parentElement;
    if (lastLine !== null && line !== lastLine) joined += "\n";
    lastLine = line;
    nodes.push({ node, start: joined.length });
    joined += node.data;
  }

  // The text node an offset is in: the last that starts at or before it.
  const nodeAt = (offset: number) => {
    let low = 0;
    let high = nodes.length - 1;
    while (low < high) {
      const middle = (low + high + 1) >> 1;
      if (nodes[middle]!.start <= offset) low = middle;
      else high = middle - 1;
    }
    return nodes[low]!;
  };
  return matchOffsets(fold(joined), needle).map((start) => {
    const end = start + needle.length;
    const first = nodeAt(start);
    const last = nodeAt(end - 1);
    const range = root.ownerDocument.createRange();
    range.setStart(first.node, start - first.start);
    range.setEnd(last.node, end - last.start);
    return range;
  });
}

/** Shows the matches, `active` among them, or none. */
export function highlight(ranges: readonly Range[], active: number): void {
  if (typeof CSS === "undefined" || !("highlights" in CSS)) return;
  if (ranges.length === 0) {
    CSS.highlights.delete(MATCHES);
    CSS.highlights.delete(ACTIVE);
    return;
  }
  CSS.highlights.set(MATCHES, new Highlight(...ranges.filter((_, index) => index !== active)));
  const current = ranges[active];
  if (current) CSS.highlights.set(ACTIVE, new Highlight(current));
  else CSS.highlights.delete(ACTIVE);
}

/** Whether an element scrolls its content, across or down. */
function scrolls(element: Element): boolean {
  const style = getComputedStyle(element);
  return (
    (/auto|scroll/.test(style.overflowX) && element.scrollWidth > element.clientWidth) ||
    (/auto|scroll/.test(style.overflowY) && element.scrollHeight > element.clientHeight)
  );
}

/**
 * Scrolls a match into sight: within the elements around it that scroll (a table, a code block), then the window,
 * which puts it in the middle unless it's in sight already, below the header (`top`).
 */
export function reveal(range: Range, top: number): void {
  for (let element = range.startContainer.parentElement; element; element = element.parentElement) {
    if (element === document.body || element === document.documentElement) break;
    if (!scrolls(element)) continue;
    const rect = range.getBoundingClientRect();
    const box = element.getBoundingClientRect();
    if (rect.left < box.left || rect.right > box.right) element.scrollLeft += rect.left - box.left - box.width / 2;
    if (rect.top < box.top || rect.bottom > box.bottom) element.scrollTop += rect.top - box.top - box.height / 2;
  }
  const rect = range.getBoundingClientRect();
  if (rect.top < top || rect.bottom > window.innerHeight) {
    window.scrollBy({ top: rect.top - (top + (window.innerHeight - top) / 2) });
  }
}

/** The first match from the top of what's in sight (below `top`) on, or else the first. */
export function firstInSight(ranges: readonly Range[], top: number): number {
  const index = ranges.findIndex((range) => range.getBoundingClientRect().bottom > top);
  return index === -1 ? 0 : index;
}

/** Where each match is down the page, from 0 at its top to 1 at its bottom, for the marks by the scroll bar. */
export function markPositions(ranges: readonly Range[]): number[] {
  const height = document.documentElement.scrollHeight;
  if (height <= 0) return [];
  return ranges.map((range) => {
    const rect = range.getBoundingClientRect();
    return Math.min(1, Math.max(0, (rect.top + window.scrollY) / height));
  });
}
