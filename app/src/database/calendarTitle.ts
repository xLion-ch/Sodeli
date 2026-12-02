import type { CellValue } from "../store/databases";

/**
 * A calendar's events' titles, made from a template of text and property tokens (store/calendars.ts), and read back
 * when an event's title is edited in a calendar app. server/src/CalDav/Title.php does the same, and both are tested
 * on the same cases (server/tests/fixtures/calendar-titles.json).
 *
 * A token shows a checkbox as "x" when ticked and as nothing when not, a select as its option's name, and a text, a
 * link or the row's name as it is. Read back, "x", "X" and "✓" are ticked and nothing unticked, a select takes the
 * longest option's name that matches (in any case), and the one free-text token takes the rest. Spaces count as any
 * number of spaces. A title that doesn't fit the template, with an option that doesn't exist, say, goes into the row's
 * name whole, and its cells stay as they are.
 */

/** A template's part: text, or a column's key (database/columns.ts), "title" for the row's name. */
export type TitlePart = string | { column: string };

/** What a template needs to know of the database's properties. */
export interface TitleProperty {
  id: string;
  type: string;
  options: { id: string; name: string }[];
}

export const TITLE_KEY = "title";

/** The types a token can be of: free text, and the two that are read back as they're written. */
export const FREE_TEXT_TYPES = ["text", "url"] as const;
export const TOKEN_TYPES = [...FREE_TEXT_TYPES, "select", "checkbox"] as const;

const CHECKED = ["x", "✓"];
const SPACE = "[ \\t\\n\\r]";
/** Not followed by a letter or a digit: "x" isn't "xylophone"'s start, and "In" isn't "Infinite"'s. */
const WORD_END = "(?![\\p{L}\\p{N}])";

type Token = { kind: "title" } | { kind: "text" | "select" | "checkbox"; property: TitleProperty } | null;

function tokenOf(part: { column: string }, properties: TitleProperty[]): Token {
  if (part.column === TITLE_KEY) return { kind: "title" };
  const property = properties.find((candidate) => candidate.id === part.column);
  if (!property) return null;
  if ((FREE_TEXT_TYPES as readonly string[]).includes(property.type)) return { kind: "text", property };
  if (property.type === "select" || property.type === "checkbox") return { kind: property.type, property };
  return null;
}

/** The template, or the row's name alone when it's empty. */
function partsOf(template: TitlePart[]): TitlePart[] {
  return template.length === 0 ? [{ column: TITLE_KEY }] : template;
}

function collapse(text: string): string {
  return text.replace(/[ \t\n\r]+/g, " ").replace(/^ | $/g, "");
}

/** An event's title: the template with the row's name and cells in it, its spaces collapsed. */
export function renderTitle(
  template: TitlePart[],
  title: string,
  cells: Record<string, unknown>,
  properties: TitleProperty[],
): string {
  const text = partsOf(template)
    .map((part) => {
      if (typeof part === "string") return part;
      const token = tokenOf(part, properties);
      if (token === null) return "";
      if (token.kind === "title") return title;
      const value = cells[token.property.id];
      if (token.kind === "checkbox") return value === true ? "x" : "";
      if (token.kind === "select") return token.property.options.find((option) => option.id === value)?.name ?? "";
      return typeof value === "string" ? value : "";
    })
    .join("");
  return collapse(text);
}

function escape(text: string): string {
  return text.replace(/[\\^$.*+?()[\]{}|/]/g, "\\$&");
}

/** Text in the template, any run of spaces in it standing for any number of them. */
function literal(text: string): string {
  return text
    .split(/[ \t\n\r]+/)
    .map(escape)
    .join(`${SPACE}*`);
}

/** The options' names, longest first, so that the longest that matches wins. */
function optionNames(property: TitleProperty): string[] {
  return property.options
    .map((option) => collapse(option.name))
    .filter((name) => name !== "")
    .sort((a, b) => [...b].length - [...a].length);
}

/**
 * A row's name and cells as an event's title gives them: the name (absent when the template doesn't show it, unless
 * the title doesn't fit) and the cells of the template's tokens.
 */
export function parseTitle(
  template: TitlePart[],
  summary: string,
  properties: TitleProperty[],
): { title?: string; cells: Record<string, CellValue> } {
  const groups: Exclude<Token, null>[] = [];
  let source = `^${SPACE}*`;
  for (const part of partsOf(template)) {
    if (typeof part === "string") {
      source += literal(part);
      continue;
    }
    const token = tokenOf(part, properties);
    if (token === null) continue;
    groups.push(token);
    if (token.kind === "title" || token.kind === "text") source += "([\\s\\S]*?)";
    else {
      const names = token.kind === "checkbox" ? CHECKED : optionNames(token.property);
      const choices = names.map((name) => name.split(" ").map(escape).join(`${SPACE}+`)).join("|");
      source += names.length === 0 ? "()" : `(?:(${choices})${WORD_END})?`;
    }
  }
  source += `${SPACE}*$`;
  const match = new RegExp(source, "iu").exec(summary);
  if (!match) return { title: collapse(summary), cells: {} };
  const parsed: { title?: string; cells: Record<string, CellValue> } = { cells: {} };
  groups.forEach((token, index) => {
    const found = match[index + 1] ?? "";
    if (token.kind === "title") parsed.title = collapse(found);
    else if (token.kind === "text") parsed.cells[token.property.id] = collapse(found);
    else if (token.kind === "checkbox") parsed.cells[token.property.id] = found !== "";
    else {
      const wanted = collapse(found).toLowerCase();
      parsed.cells[token.property.id] =
        found === ""
          ? null
          : (token.property.options.find((option) => collapse(option.name).toLowerCase() === wanted)?.id ?? null);
    }
  });
  return parsed;
}
