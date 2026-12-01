import { fileIdOf } from "../store/files";
import type { Snapshot } from "../store/versions";
import { type MarkdownTable, pageToMarkdown } from "./markdown";

/**
 * Pages as Markdown files in folders, for a ZIP: a page without subpages is a file named after its title; a page with
 * subpages is a folder of that name holding its own file and its subpages'. Names are made safe for Windows, macOS and
 * Linux, and unique in their folder whatever their case. Links between the pages become relative links between their
 * files; a link to a page outside the export keeps only its title. A page's files (images, attachments) go
 * beside its own file, in the same folder, under names unique there too, and its Markdown links to them. A database's
 * file holds its rows as a table, with a CSV of them beside it, and its rows are its subpages.
 */
export interface ExportNode {
  id: string;
  title: string;
  children: ExportNode[];
}

export interface ExportFile {
  path: string;
  content: string;
}

/** Databases' rows, by the database's id, and rows' properties, by the row's (exportPages.ts). */
export interface DatabaseExports {
  tables: Map<string, { table: MarkdownTable; csv: string }>;
  properties: Map<string, [string, string][]>;
}

/** A file in pages, to be written at `path` in the export: the file of that id in the space. */
export interface ExportAttachment {
  path: string;
  file: string;
}

/** The longest name a file or folder gets, before ".md": paths stay short enough for Windows. */
const NAME_MAX = 80;
const RESERVED = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\..*)?$/i;

/** A title as a file or folder name that every system takes. */
export function safeName(title: string, untitled = "Untitled"): string {
  const name = title
    .normalize("NFC")
    // Characters Windows forbids, and control characters, which no system wants.
    // eslint-disable-next-line no-control-regex
    .replace(/[<>:"/\\|?*\u0000-\u001f\u007f]/g, "-")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, NAME_MAX)
    // Windows drops dots and spaces at the end.
    .replace(/[. ]+$/, "")
    .trim();
  if (name === "" || /^\.+$/.test(name)) return untitled;
  return RESERVED.test(name) ? `${name}_` : name;
}

/** Each page's file path, by id. `folder` is where the pages go ("" for the top). */
export function planPaths(nodes: ExportNode[], folder = "", untitled = "Untitled"): Map<string, string> {
  const paths = new Map<string, string>();
  const taken = new Set<string>();
  const unique = (name: string) => {
    let candidate = name;
    for (let n = 2; taken.has(candidate.toLowerCase()); n++) candidate = `${name} (${n})`;
    taken.add(candidate.toLowerCase());
    return candidate;
  };
  for (const node of nodes) {
    const name = unique(safeName(node.title, untitled));
    const prefix = folder === "" ? "" : `${folder}/`;
    if (node.children.length === 0) {
      paths.set(node.id, `${prefix}${name}.md`);
      continue;
    }
    // The folder's own page first, so that a subpage of the same name gets " (2)".
    const inner = `${prefix}${name}`;
    const own = new Map([[node.id, `${inner}/${name}.md`]]);
    const children = planPaths([{ id: "\0own", title: name, children: [] }, ...node.children], inner, untitled);
    children.delete("\0own");
    for (const [id, path] of [...own, ...children]) paths.set(id, path);
  }
  return paths;
}

/** The path from one file to another, relative, with "/" as the separator, each part escaped for a link. */
export function relativePath(from: string, to: string): string {
  const fromParts = from.split("/").slice(0, -1);
  const toParts = to.split("/");
  let common = 0;
  while (common < fromParts.length && common < toParts.length - 1 && fromParts[common] === toParts[common]) common++;
  const up = fromParts.slice(common).map(() => "..");
  return [...up, ...toParts.slice(common)].map((part) => (part === ".." ? part : encodeURIComponent(part))).join("/");
}

/**
 * The pages' files: each page's snapshot as Markdown, at its planned path, and the files in the pages, beside them.
 * `titleOf` names pages linked to, the exported ones and others, and `fileName` the files on the device, for a file
 * whose block has no name of its own.
 */
export function exportFiles(
  nodes: ExportNode[],
  snapshots: Map<string, Snapshot>,
  titleOf: (page: string) => string,
  folder = "",
  untitled = "Untitled",
  fileName: (file: string) => string | undefined = () => undefined,
  databases: DatabaseExports = { tables: new Map(), properties: new Map() },
): { files: ExportFile[]; attachments: ExportAttachment[] } {
  const paths = planPaths(nodes, folder, untitled);
  const taken = takenNames(paths.values());
  // Each file once per folder, however many of its pages use it.
  const placed = new Map<string, string>();
  const attachments: ExportAttachment[] = [];
  const files: ExportFile[] = [];
  for (const [id, path] of paths) {
    const snapshot = snapshots.get(id);
    if (!snapshot) continue;
    const here = path.slice(0, path.lastIndexOf("/") + 1);
    const fileTo = (url: string, name: string) => {
      const file = fileIdOf(url);
      if (file === null) return null;
      const key = `${here}\0${file}`;
      let target = placed.get(key);
      if (target === undefined) {
        target = here + uniqueIn(taken, here, safeFileName(name.trim() || fileName(file) || "file"));
        placed.set(key, target);
        attachments.push({ path: target, file });
      }
      return relativePath(path, target);
    };
    const content = pageToMarkdown(
      snapshot,
      {
        linkTo: (page) => {
          const target = paths.get(page);
          return target === undefined ? null : relativePath(path, target);
        },
        titleOf,
        fileTo,
        table: databases.tables.get(id)?.table,
        properties: databases.properties.get(id),
      },
      untitled,
    );
    files.push({ path, content });
    // A database's rows as CSV too, beside its file.
    const csv = databases.tables.get(id)?.csv;
    if (csv !== undefined)
      files.push({ path: here + uniqueIn(taken, here, `${safeName(snapshot.title, untitled)}.csv`), content: csv });
  }
  return { files, attachments };
}

/** A file's name as every system takes it, its extension kept. */
export function safeFileName(name: string): string {
  const dot = name.lastIndexOf(".");
  const extension = dot > 0 && name.length - dot <= 10 ? safeName(name.slice(dot + 1), "").replace(/[ .]/g, "") : "";
  const base = safeName(extension ? name.slice(0, dot) : name, "file");
  return extension ? `${base}.${extension}` : base;
}

/** The names in each folder ("" for the top, else ending in "/") that the pages' files and folders take, lowercase. */
function takenNames(paths: Iterable<string>): Map<string, Set<string>> {
  const taken = new Map<string, Set<string>>();
  for (const path of paths) {
    const parts = path.split("/");
    parts.forEach((part, index) => {
      const folder = parts
        .slice(0, index)
        .map((name) => `${name}/`)
        .join("");
      if (!taken.has(folder)) taken.set(folder, new Set());
      taken.get(folder)!.add(part.toLowerCase());
    });
  }
  return taken;
}

/** A name not taken in the folder yet, " (2)" and on before its extension, which then takes it. */
function uniqueIn(taken: Map<string, Set<string>>, folder: string, name: string): string {
  if (!taken.has(folder)) taken.set(folder, new Set());
  const names = taken.get(folder)!;
  const dot = name.lastIndexOf(".");
  const [base, extension] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ""];
  let candidate = name;
  for (let n = 2; names.has(candidate.toLowerCase()); n++) candidate = `${base} (${n})${extension}`;
  names.add(candidate.toLowerCase());
  return candidate;
}
