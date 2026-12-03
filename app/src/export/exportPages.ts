import { ApiError, OfflineError } from "../api/client";
import type { EditorBlock } from "../store/blocks";
import { fileIdOf, keepFile, type LocalFile, localFile } from "../store/files";
import { inlineImagesIn } from "../store/inlineImages";
import { cellText, type Column, columnName, columnsOf, columnType, valueOf } from "../database/columns";
import { type DateValue, loadDatabase, type Row } from "../store/databases";
import { listPages, type Page, type PageNode, pageTree } from "../store/pages";
import type { LocalStore } from "../store/store";
import type { SyncServer } from "../store/sync";
import { snapshotOf, type Snapshot } from "../store/versions";
import { toCsv } from "./csv";
import {
  type DatabaseExports,
  type ExportAttachment,
  type ExportFile,
  type ExportNode,
  exportFiles,
  safeName,
} from "./files";
import { zip } from "./zip";

/**
 * The Markdown export, from the local store, so that it works offline: one page as a .md file, a page with its
 * subpages as a ZIP, or every space as a ZIP with a folder each. Pages in the trash are left out. A page's files go
 * beside it, and make even one page a ZIP: those not on the device are fetched from the server first (`server`), and
 * kept; one that can't be had is left out, and its link leads nowhere. A database is its rows as a table and as CSV,
 * and its rows are its subpages, each with its properties.
 */
export type Export = {
  name: string;
  type: "text/markdown" | "application/zip" | "application/pdf";
  data: Uint8Array<ArrayBuffer>;
};

export interface ExportTexts {
  /** A page's name while it has no title. */
  untitled: string;
  /** The ZIP of everything. */
  everything: string;
  /** A database's column of its rows' titles ("Name" by default). */
  titleColumn?: string;
  /** The language dates are written in, in a database's Markdown (English by default; its CSV has them as ISO 8601). */
  locale?: string;
}

/** One page, with its subpages or without. */
export async function exportPage(
  store: LocalStore,
  space: string,
  page: string,
  subpages: boolean,
  texts: ExportTexts,
  server?: Pick<SyncServer, "downloadFile">,
): Promise<Export | null> {
  const pages = await listPages(store, space);
  const node = find(pageTree(pages), page);
  if (!node) return null;
  const root: ExportNode = subpages ? toExport(node) : { id: node.id, title: node.title, children: [] };
  const titleOf = titles(pages, texts);
  const pageSnapshots = await snapshots(store, space, [root]);
  const found = await filesOf(store, space, pageSnapshots, server);
  const { files, attachments } = exportFiles(
    [root],
    pageSnapshots,
    titleOf,
    "",
    texts.untitled,
    (file) => found.get(file)?.name,
    await databaseExports(store, space, pages, pageSnapshots, texts),
  );
  const name = safeName(node.title, texts.untitled);
  const binaries = await contents(attachments, found);
  if (files.length === 1 && root.children.length === 0 && binaries.length === 0) {
    return { name: `${name}.md`, type: "text/markdown", data: new TextEncoder().encode(files[0]!.content) };
  }
  return { name: `${name}.zip`, type: "application/zip", data: zip([...files, ...binaries]) };
}

/** Every space's pages, each space a folder named after it. */
export async function exportEverything(
  store: LocalStore,
  spaces: { id: string; name: string }[],
  texts: ExportTexts,
  server?: Pick<SyncServer, "downloadFile">,
): Promise<Export> {
  const files: (ExportFile | { path: string; content: Uint8Array })[] = [];
  const folders = new Set<string>();
  for (const space of spaces) {
    let folder = safeName(space.name, texts.untitled);
    for (let n = 2; folders.has(folder.toLowerCase()); n++) folder = `${safeName(space.name, texts.untitled)} (${n})`;
    folders.add(folder.toLowerCase());
    const pages = await listPages(store, space.id);
    const roots = pageTree(pages).map(toExport);
    const spaceSnapshots = await snapshots(store, space.id, roots);
    const found = await filesOf(store, space.id, spaceSnapshots, server);
    const exported = exportFiles(
      roots,
      spaceSnapshots,
      titles(pages, texts),
      folder,
      texts.untitled,
      (file) => found.get(file)?.name,
      await databaseExports(store, space.id, pages, spaceSnapshots, texts),
    );
    files.push(...exported.files, ...(await contents(exported.attachments, found)));
  }
  return { name: `${safeName(texts.everything)}.zip`, type: "application/zip", data: zip(files) };
}

/**
 * The files the pages' blocks use, images in their text too, from the device, or fetched from the server and kept.
 * Those neither has now are missing from the answer.
 */
export async function filesOf(
  store: LocalStore,
  space: string,
  pages: Map<string, Snapshot>,
  server: Pick<SyncServer, "downloadFile"> | undefined,
): Promise<Map<string, Pick<LocalFile, "name" | "blob" | "type">>> {
  const ids = new Set<string>();
  const walk = (blocks: EditorBlock[]) => {
    for (const block of blocks) {
      for (const url of [block.props.url, ...inlineImagesIn(block.content).map((image) => image.url)]) {
        const id = fileIdOf(url);
        if (id !== null) ids.add(id);
      }
      walk(block.children);
    }
  };
  for (const page of pages.values()) {
    walk(page.blocks);
  }
  const found = new Map<string, Pick<LocalFile, "name" | "blob" | "type">>();
  for (const id of ids) {
    const here = await localFile(store, space, id);
    if (here) {
      found.set(id, here);
      continue;
    }
    if (!server) continue;
    try {
      const fetched = await server.downloadFile(space, id);
      await keepFile(store, space, id, fetched);
      found.set(id, fetched);
    } catch (error) {
      if (!(error instanceof OfflineError || error instanceof ApiError)) throw error;
    }
  }
  return found;
}

/**
 * The exported databases' rows, as a table and as CSV, and the exported rows' properties: every column, whatever a
 * view hides, and the rows in the database's own order. `also` names more databases to give the rows of, such as those
 * inline in the exported pages.
 */
export async function databaseExports(
  store: LocalStore,
  space: string,
  pages: Page[],
  exported: Map<string, Snapshot>,
  texts: ExportTexts,
  also: ReadonlySet<string> = new Set(),
): Promise<DatabaseExports> {
  const tables: DatabaseExports["tables"] = new Map();
  const properties: DatabaseExports["properties"] = new Map();
  const locale = texts.locale ?? "en";
  const databases = new Set(
    pages
      .filter(
        (page) =>
          page.kind === "database" &&
          (exported.has(page.id) ||
            also.has(page.id) ||
            pages.some((row) => row.parent === page.id && exported.has(row.id))),
      )
      .map((page) => page.id),
  );
  for (const id of databases) {
    const data = await loadDatabase(store, space, id);
    if (!data) continue;
    const columns = columnsOf(data);
    const others = columns.slice(1);
    const names = columns.map((column) => columnName(column, texts.titleColumn ?? "Name"));
    const title = (row: Row) => (row.title.trim() === "" ? texts.untitled : row.title);
    const markdown = (row: Row, column: Column) => {
      const value = valueOf(data, row, column);
      if (columnType(column) === "checkbox") return value === true ? "✓" : "";
      return cellText(data, column, value, locale);
    };
    const csv = (row: Row, column: Column) => {
      const value = valueOf(data, row, column);
      if (columnType(column) === "date" && value !== null) {
        const { start, end } = value as DateValue;
        return end ? `${start}/${end}` : start;
      }
      return cellText(data, column, value, locale);
    };
    if (exported.has(id) || also.has(id)) {
      tables.set(id, {
        table: {
          columns: names,
          rows: data.rows.map((row) => ({
            page: row.id,
            title: title(row),
            cells: others.map((column) => markdown(row, column)),
          })),
        },
        csv: toCsv([names, ...data.rows.map((row) => [title(row), ...others.map((column) => csv(row, column))])]),
      });
    }
    for (const row of data.rows) {
      if (!exported.has(row.id)) continue;
      const list = others.flatMap((column): [string, string][] => {
        const text = markdown(row, column);
        return text === "" ? [] : [[columnName(column, ""), text]];
      });
      if (list.length > 0) properties.set(row.id, list);
    }
  }
  return { tables, properties };
}

/** The files to write, with their contents, as far as they're had. */
async function contents(
  attachments: ExportAttachment[],
  found: Map<string, Pick<LocalFile, "blob">>,
): Promise<{ path: string; content: Uint8Array }[]> {
  const written: { path: string; content: Uint8Array }[] = [];
  for (const { path, file } of attachments) {
    const blob = found.get(file)?.blob;
    if (blob) written.push({ path, content: new Uint8Array(await blob.arrayBuffer()) });
  }
  return written;
}

export function toExport(node: PageNode): ExportNode {
  return { id: node.id, title: node.title, children: node.children.map(toExport) };
}

export function find(nodes: PageNode[], id: string): PageNode | undefined {
  for (const node of nodes) {
    if (node.id === id) return node;
    const found = find(node.children, id);
    if (found) return found;
  }
  return undefined;
}

export async function snapshots(store: LocalStore, space: string, nodes: ExportNode[]): Promise<Map<string, Snapshot>> {
  const all = new Map<string, Snapshot>();
  const walk = async (list: ExportNode[]) => {
    for (const node of list) {
      const snapshot = await snapshotOf(store, space, node.id);
      if (snapshot) all.set(node.id, snapshot);
      await walk(node.children);
    }
  };
  await walk(nodes);
  return all;
}

export function titles(pages: { id: string; title: string }[], texts: ExportTexts): (page: string) => string {
  const byId = new Map(pages.map((page) => [page.id, page.title]));
  return (page) => {
    const title = byId.get(page) ?? "";
    return title.trim() === "" ? texts.untitled : title;
  };
}
