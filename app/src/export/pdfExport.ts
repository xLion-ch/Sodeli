import type { EditorBlock } from "../store/blocks";
import { fileIdOf } from "../store/files";
import { listPages, pageTree } from "../store/pages";
import type { LocalStore } from "../store/store";
import type { SyncServer } from "../store/sync";
import {
  databaseExports,
  type Export,
  type ExportTexts,
  filesOf,
  find,
  snapshots,
  titles,
  toExport,
} from "./exportPages";
import type { ExportNode } from "./files";
import { safeName } from "./files";
import { DEFAULT_THEME } from "@mantine/core";
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { parseIcon } from "../components/pageIcons";
import { mathMarkup } from "../editor/math";
import { DEFAULT_LAYOUT, pdfDocument, type PdfImage, type PdfLayout, type PdfPage } from "./pdf";
import { renderPdf } from "./pdfRender";
import { dataUrl, opaquePng } from "./png";

/**
 * The PDF export, from the local store, so that it works offline: one page, or a page with its subpages (a database's
 * rows among them), one after the other in the sidebar's order. Their images come from the device, or are fetched
 * from the server first and kept, as for the Markdown export; one that can't be had shows as its name. Inline
 * databases show their rows. The layout is the export dialog's.
 */
export async function exportPdf(
  store: LocalStore,
  space: string,
  page: string,
  subpages: boolean,
  texts: ExportTexts,
  server?: Pick<SyncServer, "downloadFile">,
  layout: PdfLayout = DEFAULT_LAYOUT,
): Promise<Export | null> {
  const pages = await listPages(store, space);
  const node = find(pageTree(pages), page);
  if (!node) return null;
  const root: ExportNode = subpages ? toExport(node) : { id: node.id, title: node.title, children: [] };
  const pageSnapshots = await snapshots(store, space, [root]);
  const inline = new Set<string>();
  for (const snapshot of pageSnapshots.values()) inlineDatabases(snapshot.blocks, inline);
  const databases = await databaseExports(store, space, pages, pageSnapshots, texts, inline);
  const found = await filesOf(store, space, pageSnapshots, server);

  const images = new Map<string, PdfImage>();
  for (const [id, file] of found) {
    const image = await pictureOf(file.blob, file.type);
    if (image) images.set(`sodeli-file:${id}`, image);
  }
  const icons = new Map<string, PdfImage>();
  for (const snapshot of layout.icons ? pageSnapshots.values() : []) {
    if (snapshot.icon && !icons.has(snapshot.icon)) {
      const image = await iconPicture(snapshot.icon);
      if (image) icons.set(snapshot.icon, image);
    }
  }

  const formulas = new Map<string, PdfImage>();
  for (const snapshot of pageSnapshots.values()) {
    for (const latex of formulasIn(snapshot.blocks)) {
      if (formulas.has(latex)) continue;
      const image = await mathPicture(latex);
      if (image) formulas.set(latex, image);
    }
  }

  const ordered: PdfPage[] = [];
  const walk = (list: ExportNode[], parent: string | null) => {
    for (const item of list) {
      const snapshot = pageSnapshots.get(item.id);
      if (snapshot) {
        ordered.push({
          id: item.id,
          parent,
          snapshot,
          properties: databases.properties.get(item.id),
          table: databases.tables.get(item.id)?.table,
        });
      }
      walk(item.children, item.id);
    }
  };
  walk([root], null);

  const tables = new Map([...databases.tables].map(([id, { table }]) => [id, table]));
  const titleOf = titles(pages, texts);
  const definition = pdfDocument({
    pages: ordered,
    titleOf,
    tables,
    assets: {
      image: (url) => (fileIdOf(url) === null ? undefined : images.get(url)),
      icon: (icon) => icons.get(icon),
      math: (latex) => formulas.get(latex),
    },
    untitled: texts.untitled,
    title: titleOf(node.id),
    layout,
  });
  const data = await renderPdf(definition);
  return { name: `${safeName(node.title, texts.untitled)}.pdf`, type: "application/pdf", data };
}

function inlineDatabases(blocks: EditorBlock[], into: Set<string>): void {
  for (const block of blocks) {
    if (block.type === "database" && typeof block.props.database === "string" && block.props.database !== "") {
      into.add(block.props.database);
    }
    inlineDatabases(block.children, into);
  }
}

/** The longest side a picture keeps in the PDF, in pixels: enough for print, without the PDF growing huge. */
const MAX_SIDE = 2400;

/**
 * An image file as a picture pdfmake takes: a JPEG as it is, while it isn't larger than MAX_SIDE, and smaller as a
 * JPEG again when it is; any other image the browser can show (PNG, GIF, WebP…) drawn again as an opaque PNG (png.ts
 * says why). Undefined for a file that isn't an image the browser can read.
 */
async function pictureOf(blob: Blob, type: string): Promise<PdfImage | undefined> {
  if (!/^image\//.test(type) || type === "image/svg+xml") return undefined;
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(blob);
  } catch {
    return undefined;
  }
  try {
    const { width, height } = bitmap;
    if (width === 0 || height === 0) return undefined;
    const jpeg = type === "image/jpeg" || type === "image/jpg";
    const scale = Math.min(1, MAX_SIDE / Math.max(width, height));
    if (jpeg && scale === 1) {
      return { data: dataUrl("image/jpeg", new Uint8Array(await blob.arrayBuffer())), width, height };
    }
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const context = canvas.getContext("2d");
    if (!context) return undefined;
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    if (jpeg) return { data: canvas.toDataURL("image/jpeg", 0.88), width: canvas.width, height: canvas.height };
    return { data: await pngOf(context, canvas.width, canvas.height), width: canvas.width, height: canvas.height };
  } finally {
    bitmap.close();
  }
}

async function pngOf(context: CanvasRenderingContext2D, width: number, height: number): Promise<string> {
  return dataUrl("image/png", await opaquePng(width, height, context.getImageData(0, 0, width, height).data));
}

/** The LaTeX of the formula blocks among blocks, those nested in others too. */
function formulasIn(blocks: EditorBlock[]): string[] {
  return blocks.flatMap((block) => [
    ...(block.type === "math" && typeof block.props.latex === "string" && block.props.latex.trim() !== ""
      ? [block.props.latex.trim()]
      : []),
    ...formulasIn(block.children),
  ]);
}

/** How large a formula's font is as it's drawn, in CSS pixels, and how many device pixels each of them is. */
const MATH_FONT = 20;
const MATH_SCALE = 3;

/**
 * A formula block as a picture: its MathML laid out by the browser, as on the page, measured, then drawn in an SVG's
 * foreignObject onto a canvas. Undefined where the browser won't let the canvas be read after that (Safari's taint
 * of foreignObject), and the PDF has its LaTeX instead.
 */
async function mathPicture(latex: string): Promise<PdfImage | undefined> {
  const style = `display: inline-block; padding: 4px; font-size: ${MATH_FONT}px; color: #000; background: #fff;`;
  const holder = document.createElement("div");
  holder.setAttribute("style", `${style} position: fixed; left: -10000px; top: 0;`);
  holder.innerHTML = mathMarkup(latex, true);
  document.body.append(holder);
  const { width, height } = holder.getBoundingClientRect();
  holder.remove();
  if (width === 0 || height === 0) return undefined;
  const w = Math.ceil(width);
  const h = Math.ceil(height);
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><foreignObject width="100%" height="100%">` +
    `<div xmlns="http://www.w3.org/1999/xhtml" style="${style} font-family: math;">${mathMarkup(latex, true, true)}</div>` +
    `</foreignObject></svg>`;
  try {
    const image = new Image();
    image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = w * MATH_SCALE;
    canvas.height = h * MATH_SCALE;
    const context = canvas.getContext("2d");
    if (!context) return undefined;
    context.fillStyle = "#fff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return { data: await pngOf(context, canvas.width, canvas.height), width: canvas.width, height: canvas.height };
  } catch {
    return undefined;
  }
}

/**
 * A page's icon as a picture: one of the app's icons on its tile, as the app shows it in the light scheme, or an
 * emoji, drawn by the system's emoji font, since the PDF's fonts have none.
 */
async function iconPicture(icon: string): Promise<PdfImage | undefined> {
  const parsed = parseIcon(icon);
  if (parsed === null) return undefined;
  if (parsed.kind === "emoji") return emojiPicture(parsed.emoji);
  const shades = DEFAULT_THEME.colors[parsed.color];
  const holder = document.createElement("div");
  const root = createRoot(holder);
  flushSync(() => root.render(createElement(parsed.Icon, { size: 88, stroke: 1.75, color: shades[7] })));
  const svg = holder.innerHTML;
  root.unmount();
  const size = 128;
  try {
    const image = new Image();
    image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const context = canvas.getContext("2d");
    if (!context) return undefined;
    context.fillStyle = "#fff";
    context.fillRect(0, 0, size, size);
    context.fillStyle = shades[0];
    context.beginPath();
    context.roundRect(0, 0, size, size, 24);
    context.fill();
    context.drawImage(image, (size - 88) / 2, (size - 88) / 2, 88, 88);
    return { data: await pngOf(context, size, size), width: size, height: size };
  } catch {
    return undefined;
  }
}

/** An emoji as a picture, drawn by the system's emoji font. */
async function emojiPicture(emoji: string): Promise<PdfImage | undefined> {
  const size = 128;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext("2d");
  if (!context) return undefined;
  context.font = `${size * 0.8}px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif`;
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillText(emoji, size / 2, size / 2 + size * 0.05);
  return { data: await pngOf(context, size, size), width: size, height: size };
}
