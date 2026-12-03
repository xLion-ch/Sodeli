import { tableOf } from "../store/tableContent";
import { COLORS_DEFAULT } from "@blocknote/core";
import { headingNumbers, headingsOf, TOC_MAX_DEPTH, textOf, type TocSettings, tocSettings } from "../editor/toc";
import type { EditorBlock } from "../store/blocks";
import { inlineImagesIn } from "../store/inlineImages";
import { DUE, dueToMarkdown } from "../store/due";
import type { Snapshot } from "../store/versions";
import type { MarkdownTable } from "./markdown";

/**
 * Pages as a PDF: pdfmake's document definition, which pdfExport.ts hands to pdfmake on the device. Each page starts on
 * a sheet of its own (or after the one before, as its layout says), with its icon and its title, then its row
 * properties or its database's rows, then its blocks, a page break among them starting a new sheet. Its paper, margins and scale are its layout's (PdfLayout). Headings and titles are the PDF's bookmarks, and a table of contents and links to pages that are in
 * the PDF lead to them. Text is in Roboto (pdfmake's, Latin, Greek and Cyrillic), code in Courier; emoji have no font
 * here, so a page's icon is a picture (`assets.icon`), and other emoji are left out. Colours are BlockNote's light ones.
 */
export type PdfNode = string | PdfNode[] | { [key: string]: unknown };

export interface PdfPage {
  id: string;
  /** The page above it in the PDF, if any: a table of contents of a page lists those below it. */
  parent?: string | null;
  snapshot: Snapshot;
  /** A database row's properties, by name. */
  properties?: [string, string][];
  /** A database's rows. */
  table?: MarkdownTable;
}

/** A picture, as a PNG or JPEG data URL, with its size in pixels. */
export interface PdfImage {
  data: string;
  width: number;
  height: number;
}

export interface PdfOptions {
  pages: PdfPage[];
  /** A page's title, for links to it and a database's name. */
  titleOf: (page: string) => string;
  /** An inline database's rows, by its id. */
  tables: Map<string, MarkdownTable>;
  /** The pictures had for files (by their blocks' URLs), and for pages' icons. */
  assets: {
    image: (url: string) => PdfImage | undefined;
    icon: (icon: string) => PdfImage | undefined;
    /** A formula block's picture, drawn at three times a 20px font, where the device could draw it. */
    math?: (latex: string) => PdfImage | undefined;
  };
  untitled: string;
  /** The document's title, in the PDF's properties. */
  title: string;
  /** Its paper, margins, scale and what it shows; DEFAULT_LAYOUT's where not given. */
  layout?: PdfLayout;
}

export const PAPERS = ["A4", "A3", "A5", "LETTER", "LEGAL"] as const;
export type Paper = (typeof PAPERS)[number];

/** The papers' sizes, portrait, in points, as pdfmake's standardPageSizes. */
const PAPER_SIZE: Record<Paper, [number, number]> = {
  A4: [595.28, 841.89],
  A3: [841.89, 1190.55],
  A5: [419.53, 595.28],
  LETTER: [612, 792],
  LEGAL: [612, 1008],
};

export const MARGINS = ["narrow", "normal", "wide"] as const;
export type Margins = (typeof MARGINS)[number];

/** Margins of 1.27, 2 and 3 cm, in points. */
const MARGIN: Record<Margins, number> = { narrow: 36, normal: 56, wide: 85 };

/** The scales a PDF's content may have, from half to twice its size. */
export const SCALE_MIN = 0.5;
export const SCALE_MAX = 2;

/** How a PDF is laid out, as the export's dialog chooses it. */
export interface PdfLayout {
  paper: Paper;
  orientation: "portrait" | "landscape";
  margins: Margins;
  /** The content's size, 1 for as it is: its text, pictures and gaps, within the margins. */
  scale: number;
  pageNumbers: boolean;
  /** Pages' icons above their titles. */
  icons: boolean;
  /** Each page starting a sheet of its own, else after the one before. */
  newSheet: boolean;
}

export const DEFAULT_LAYOUT: PdfLayout = {
  paper: "A4",
  orientation: "portrait",
  margins: "normal",
  scale: 1,
  pageNumbers: true,
  icons: true,
  newSheet: true,
};

/** A layout as stored, its values that are one, the default's for the rest. */
export function readLayout(value: unknown): PdfLayout {
  const stored = typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
  const flag = (key: "pageNumbers" | "icons" | "newSheet") =>
    typeof stored[key] === "boolean" ? stored[key] : DEFAULT_LAYOUT[key];
  return {
    paper: PAPERS.includes(stored.paper as Paper) ? (stored.paper as Paper) : DEFAULT_LAYOUT.paper,
    orientation: stored.orientation === "landscape" ? "landscape" : "portrait",
    margins: MARGINS.includes(stored.margins as Margins) ? (stored.margins as Margins) : DEFAULT_LAYOUT.margins,
    scale:
      typeof stored.scale === "number" && Number.isFinite(stored.scale)
        ? Math.min(SCALE_MAX, Math.max(SCALE_MIN, Math.round(stored.scale * 100) / 100))
        : DEFAULT_LAYOUT.scale,
    pageNumbers: flag("pageNumbers"),
    icons: flag("icons"),
    newSheet: flag("newSheet"),
  };
}

/** The space within a sheet's margins, in points: its width and its height. */
export function contentSize(layout: PdfLayout): { width: number; height: number } {
  const [short, long] = PAPER_SIZE[layout.paper];
  const [width, height] = layout.orientation === "portrait" ? [short, long] : [long, short];
  const margin = MARGIN[layout.margins];
  return { width: width - 2 * margin, height: height - 2 * margin };
}

const DIMMED = "#868e96";
const BORDER = "#dee2e6";
const LINK = "#1c7ed6";
const CALLOUT: Record<string, string> = { info: "#e7f5ff", tip: "#fff9db", success: "#ebfbee", warning: "#fff5f5" };
const HEADING_SIZE = [20, 16, 14, 12, 11, 11];

/**
 * The document's definition. Its content is made as for a sheet `scale` times smaller, then every size in it (text,
 * pictures, gaps, lines) made `scale` times larger: as if zoomed, so that it fits within the margins whatever the
 * scale. The margins and the page numbers keep their size.
 */
export function pdfDocument(options: PdfOptions): Record<string, unknown> {
  const layout = options.layout ?? DEFAULT_LAYOUT;
  const included = new Set(options.pages.map((page) => page.id));
  const size = contentSize(layout);
  const context: Context = {
    ...options,
    layout,
    included,
    depth: 0,
    width: size.width / layout.scale,
    height: size.height / layout.scale,
  };
  const margin = MARGIN[layout.margins];
  const content = options.pages.map((page, index) => ({
    stack: pageContent(page, context),
    ...(index === 0 ? {} : layout.newSheet ? { pageBreak: "before" } : { margin: [0, 28, 0, 0] }),
  }));
  return {
    pageSize: layout.paper,
    pageOrientation: layout.orientation,
    pageMargins: [margin, margin, margin, margin],
    info: { title: clean(options.title), creator: "Sodeli" },
    defaultStyle: { font: "Roboto", fontSize: 10.5 * layout.scale, lineHeight: 1.25 },
    ...(layout.pageNumbers
      ? {
          footer: (current: number, count: number) => ({
            text: `${current} / ${count}`,
            alignment: "center",
            fontSize: 8,
            color: DIMMED,
            margin: [0, Math.min(20, margin / 2.8), 0, 0],
          }),
        }
      : {}),
    // A heading, or a database's title, last on its sheet goes onto the next, with what follows it.
    pageBreakBefore: (node: { headlineLevel?: unknown }, nodes: { getFollowingNodesOnPage: () => unknown[] }) =>
      node.headlineLevel === 1 && nodes.getFollowingNodesOnPage().length === 0,
    content: scaled(content, layout.scale),
  };
}

/** The sizes in a definition's nodes, in points, which scaled() makes larger or smaller. */
const SIZES = new Set(["fontSize", "width", "height", "columnGap", "x1", "x2", "y1", "y2", "lineWidth"]);
/** A table's layout's functions that answer sizes. */
const LAYOUT_SIZES = /^(padding(Left|Right|Top|Bottom)|hLineWidth|vLineWidth)$/;

/** Content with each of its sizes (SIZES, margins, tables' widths, their layouts' paddings and lines) times `by`. */
export function scaled<T>(node: T, by: number): T {
  if (by === 1) return node;
  if (Array.isArray(node)) return node.map((item: unknown) => scaled(item, by)) as T;
  if (typeof node !== "object" || node === null) return node;
  const times = (value: unknown) => (typeof value === "number" ? value * by : value);
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(node)) {
    if (SIZES.has(key) && typeof value === "number") result[key] = value * by;
    else if ((key === "margin" || key === "widths") && Array.isArray(value)) result[key] = value.map(times);
    else if (key === "layout" && typeof value === "object" && value !== null) {
      result[key] = Object.fromEntries(
        Object.entries(value).map(([name, answer]) => [
          name,
          typeof answer === "function" && LAYOUT_SIZES.test(name)
            ? (...args: unknown[]) => times((answer as (...args: unknown[]) => unknown)(...args))
            : answer,
        ]),
      );
    } else result[key] = typeof value === "string" ? value : scaled(value, by);
  }
  return result as T;
}

interface Context extends PdfOptions {
  layout: PdfLayout;
  included: Set<string>;
  depth: number;
  /** The width and the height content has, in points before it's scaled. */
  width: number;
  height: number;
}

function pageContent(page: PdfPage, context: Context): PdfNode[] {
  const { snapshot } = page;
  const nodes: PdfNode[] = [];
  const icon = snapshot.icon && context.layout.icons ? context.assets.icon(snapshot.icon) : undefined;
  if (icon) nodes.push({ image: icon.data, width: 32, height: 32, margin: [0, 0, 0, 4] });
  const title = clean(snapshot.title).trim() || context.untitled;
  nodes.push({
    text: title,
    id: `page-${page.id}`,
    outline: true,
    fontSize: 24,
    bold: true,
    lineHeight: 1.1,
    margin: [0, 0, 0, 12],
  });
  if (page.properties?.length) {
    nodes.push(
      table(
        page.properties.map(([name, value]) => [{ text: clean(name), color: DIMMED }, { text: clean(value) }]),
        ["auto", "*"],
        false,
      ),
    );
  }
  if (page.table) nodes.push(databaseTable(page.table, context));
  nodes.push(...blocks(snapshot.blocks, { ...context, page }));
  return nodes;
}

type BlockContext = Context & { page: PdfPage };

/**
 * Blocks one after the other. After a page break, what follows starts a new sheet; one with nothing after it is left
 * out, so the next page starts a sheet of its own or follows on, as the layout says.
 */
function blocks(list: EditorBlock[], context: BlockContext): PdfNode[] {
  const nodes: PdfNode[] = [];
  let number = 0;
  let previous: string | null = null;
  let breaking = false;
  for (const block of list) {
    number = block.type === "numberedListItem" ? (previous === "numberedListItem" ? number + 1 : start(block)) : 0;
    const node =
      block.type === "pageBreak"
        ? children(block, context)
        : withImages(blockNode(block, context, number), block, context);
    if (block.type === "pageBreak") breaking = true;
    if (node !== null) {
      nodes.push(breaking ? { stack: [node], pageBreak: "before" } : node);
      breaking = false;
    }
    previous = block.type;
  }
  return nodes;
}

/**
 * A block with the images in its text below it, one under the other, as large as they're shown: pdfmake puts no
 * pictures within a line of text.
 */
function withImages(node: PdfNode | null, block: EditorBlock, context: BlockContext): PdfNode | null {
  const images = inlineImagesIn(block.content).flatMap((image) => {
    const found = context.assets.image(image.url);
    if (!found) return [];
    const width = Math.min(image.width > 0 ? image.width * 0.75 : context.width, context.width);
    return [picture(found, width, Math.min(400, context.height * 0.5), { margin: [0, 0, 0, 4] })];
  });
  if (images.length === 0) return node;
  const row = { stack: images, margin: [0, 0, 0, 6] };
  return node === null ? row : { stack: [node, row] };
}

/** Children under a block, indented. */
function children(block: EditorBlock, context: BlockContext): PdfNode | null {
  if (block.children.length === 0) return null;
  return { stack: blocks(block.children, context), margin: [16, 0, 0, 0] };
}

function withChildren(node: PdfNode, block: EditorBlock, context: BlockContext): PdfNode {
  const under = children(block, context);
  return under === null ? node : { stack: [node, under] };
}

function blockNode(block: EditorBlock, context: BlockContext, number: number): PdfNode | null {
  const look = blockLook(block);
  switch (block.type) {
    case "heading": {
      const level = Math.min(Math.max(Number(block.props.level) || 1, 1), 6);
      const number = context.page.snapshot.numberHeadings ? numbersOf(context.page).get(block.id) : undefined;
      const content = runs(block.content, context);
      return withChildren(
        {
          text: number ? [{ text: `${number}  `, color: DIMMED }, ...content] : orBlank(content),
          ...look,
          id: `heading-${block.id}`,
          headlineLevel: 1,
          outline: textOf(block.content).trim() !== "",
          outlineParentId: `page-${context.page.id}`,
          outlineText: clean(`${number ? `${number} ` : ""}${textOf(block.content)}`),
          fontSize: HEADING_SIZE[level - 1],
          bold: true,
          margin: [0, level <= 2 ? 14 : 10, 0, 6],
        },
        block,
        context,
      );
    }
    case "bulletListItem":
      return listItem({ text: "•", alignment: "right" }, block, context);
    case "numberedListItem":
      return listItem({ text: `${number}.`, alignment: "right" }, block, context);
    case "checkListItem":
      return listItem(
        { svg: checkbox(block.props.checked === true), width: 9, margin: [0, 2.5, 0, 0] },
        block,
        context,
        {
          ...(block.props.checked === true ? { color: DIMMED, decoration: "lineThrough" } : {}),
        },
      );
    case "toggleListItem":
      return withChildren(paragraph(block, context, look), block, context);
    case "quote":
      return withChildren(
        {
          table: { widths: ["*"], body: [[paragraph(block, context, { ...look, margin: [0, 0, 0, 0] })]] },
          layout: {
            hLineWidth: () => 0,
            vLineWidth: (index: number) => (index === 0 ? 3 : 0),
            vLineColor: () => BORDER,
            paddingLeft: () => 10,
            paddingTop: () => 2,
            paddingBottom: () => 2,
          },
          margin: [0, 2, 0, 8],
        },
        block,
        context,
      );
    case "callout": {
      const fill = CALLOUT[String(block.props.variant)] ?? CALLOUT.info!;
      return withChildren(box(paragraph(block, context, { ...look, margin: [0, 0, 0, 0] }), fill), block, context);
    }
    case "codeBlock":
      return withChildren(
        box(
          { text: plain(block.content), font: "Courier", fontSize: 9, lineHeight: 1.15, preserveLeadingSpaces: true },
          "#f1f3f5",
        ),
        block,
        context,
      );
    case "divider":
      return withChildren(
        {
          canvas: [{ type: "line", x1: 0, y1: 0, x2: context.width, y2: 0, lineWidth: 0.75, lineColor: BORDER }],
          margin: [0, 8, 0, 8],
        },
        block,
        context,
      );
    case "image":
    case "video":
    case "audio":
    case "file": {
      const file = fileNode(block, context);
      return file === null ? children(block, context) : withChildren(file, block, context);
    }
    case "database": {
      const database = block.props.database;
      const rows = typeof database === "string" ? context.tables.get(database) : undefined;
      if (typeof database !== "string" || database === "") return children(block, context);
      return withChildren(
        {
          stack: [
            {
              text: clean(context.titleOf(database)),
              bold: true,
              fontSize: 12,
              headlineLevel: 1,
              margin: [0, 6, 0, 4],
              ...(context.included.has(database) ? { linkToDestination: `page-${database}` } : {}),
            },
            ...(rows ? [databaseTable(rows, context)] : []),
          ],
        },
        block,
        context,
      );
    }
    case "linkToPage": {
      // A link to a page, on a line of its own: to it, where the PDF has it.
      const page = block.props.page;
      if (typeof page !== "string" || page === "") return children(block, context);
      return withChildren(
        {
          text: clean(context.titleOf(page)),
          color: LINK,
          margin: [0, 0, 0, 6],
          ...(context.included.has(page) ? { linkToDestination: `page-${page}` } : {}),
        },
        block,
        context,
      );
    }
    case "math": {
      // A formula as its picture, drawn on the device (pdfExport.ts), or as its LaTeX, centred.
      const latex = typeof block.props.latex === "string" ? block.props.latex.trim() : "";
      if (latex === "") return children(block, context);
      const image = context.assets.math?.(latex);
      const node: PdfNode = image
        ? {
            image: image.data,
            // Drawn at 3× a 20px font: a fifth of it is a 12pt one, as wide as a line at most.
            width: image.width * Math.min(1 / 5, context.width / image.width),
            height: image.height * Math.min(1 / 5, context.width / image.width),
            alignment: "center",
            margin: [0, 2, 0, 8],
          }
        : { text: clean(latex), font: "Courier", fontSize: 9.5, alignment: "center", margin: [0, 2, 0, 8] };
      return withChildren(node, block, context);
    }
    case "table": {
      // A table block, its cells' text styled as in a paragraph, its header rows bold on grey, as a database's.
      const content = tableOf(block.content);
      const width = Math.max(0, ...(content?.rows.map((row) => row.length) ?? []));
      if (!content || width === 0) return children(block, context);
      const body = content.rows.map((row, index) =>
        Array.from({ length: width }, (_, column) => ({
          text: orBlank(runs(row[column] ?? [], context)),
          ...(index < content.headerRows ? { bold: true, fillColor: "#f1f3f5" } : {}),
        })),
      );
      return withChildren(table(body, Array(width).fill("*"), content.headerRows > 0), block, context);
    }
    case "toc": {
      const toc = tocNode(tocSettings(block.props), context);
      return toc === null ? children(block, context) : withChildren(toc, block, context);
    }
    default: {
      // A paragraph, or a block of no other kind, as its text.
      const node = paragraph(block, context, look);
      return withChildren(node, block, context);
    }
  }
}

/** A block's text, with its colours and alignment, and a gap below it; an empty one as a blank line. */
function paragraph(block: EditorBlock, context: BlockContext, look: Record<string, unknown>): PdfNode {
  return { text: orBlank(runs(block.content, context)), margin: [0, 0, 0, 6], ...look };
}

/** Runs, or a space for a block without text, which pdfmake still gives a line. */
function orBlank(text: PdfNode[]): PdfNode {
  return text.length === 0 ? " " : text;
}

/** A list item: its marker in a narrow column, its text and its children beside it. */
function listItem(
  marker: Record<string, unknown>,
  block: EditorBlock,
  context: BlockContext,
  textLook: Record<string, unknown> = {},
): PdfNode {
  const under = block.children.length === 0 ? [] : [{ stack: blocks(block.children, context), margin: [0, 3, 0, 0] }];
  return {
    columns: [
      { width: 14, stack: [marker] },
      {
        width: "*",
        stack: [{ text: orBlank(runs(block.content, context, textLook)), ...blockLook(block) }, ...under],
      },
    ],
    columnGap: 6,
    margin: [0, 0, 0, 3],
  };
}

function start(block: EditorBlock): number {
  const value = block.props.start;
  return typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : 1;
}

/** An image as its picture, with its caption; any other file, or an image not had, as its name. */
function fileNode(block: EditorBlock, context: BlockContext): PdfNode | null {
  const url = block.props.url;
  if (typeof url !== "string" || url === "") return null;
  const caption = typeof block.props.caption === "string" ? clean(block.props.caption).trim() : "";
  const name = typeof block.props.name === "string" ? clean(block.props.name).trim() : "";
  const image = block.type === "image" ? context.assets.image(url) : undefined;
  const below = caption === "" ? [] : [{ text: caption, fontSize: 9, color: DIMMED, margin: [0, 3, 0, 0] }];
  if (image) {
    const shown = typeof block.props.previewWidth === "number" ? block.props.previewWidth * 0.75 : context.width;
    const alignment = String(block.props.textAlignment ?? "left");
    return {
      stack: [
        // At most three quarters of a sheet high, so that it always fits on one, with its caption.
        picture(image, Math.min(shown, context.width), Math.min(600, context.height * 0.75), { alignment }),
        ...below.map((line) => ({ ...line, alignment })),
      ],
      margin: [0, 4, 0, 8],
    };
  }
  return {
    stack: [box({ text: name || "—", bold: true, fontSize: 9.5 }, "#f8f9fa"), ...below],
    margin: [0, 0, 0, 6],
  };
}

/** A picture fitted into a width and a height, never larger than its own size at 96 dpi. */
function picture(image: PdfImage, width: number, height: number, extra: Record<string, unknown> = {}): PdfNode {
  const scale = Math.min(width / image.width, height / image.height, 0.75);
  return { image: image.data, width: image.width * scale, height: image.height * scale, ...extra };
}

/** A page's headings' numbers (toc.ts's headingNumbers), worked out once per page. */
const pageNumbers = new WeakMap<Snapshot, Map<string, string>>();

function numbersOf(page: PdfPage): Map<string, string> {
  let numbers = pageNumbers.get(page.snapshot);
  if (!numbers) {
    numbers = headingNumbers(headingsOf(page.snapshot.blocks, TOC_MAX_DEPTH));
    pageNumbers.set(page.snapshot, numbers);
  }
  return numbers;
}

/** An entry of a table of contents: its text, where it leads, and how far in it is. */
interface TocEntry {
  text: string;
  destination: string;
  depth: number;
}

/** The width of a table of contents' page numbers, and how far an entry goes in per level. */
const TOC_NUMBER_WIDTH = 28;
const TOC_INDENT = 14;

/**
 * A table of contents as its settings say: its title, then the page's headings of as many layers as asked, numbered
 * if it or the page numbers them, then, where the PDF has them and it lists them, the pages below the page, each with
 * its own headings. Entries lead to what they list, where they're links; with page numbers, which pdfmake always
 * links, dots lead to them if asked. Null for one with nothing to list.
 */
function tocNode(settings: TocSettings, context: BlockContext): PdfNode | null {
  const entries: TocEntry[] = [];
  const own = (page: PdfPage, from: number, numbered: boolean) => {
    const numbers = numbered ? numbersOf(page) : null;
    for (const heading of headingsOf(page.snapshot.blocks, TOC_MAX_DEPTH)) {
      const depth = from + heading.depth;
      if (depth >= settings.depth) continue;
      const number = numbers?.get(heading.id);
      entries.push({
        text: `${number ? `${number}  ` : ""}${heading.text}`,
        destination: `heading-${heading.id}`,
        depth,
      });
    }
  };
  own(context.page, 0, settings.numbered || context.page.snapshot.numberHeadings === true);
  if (settings.pdfSubpages) {
    const levels = new Map<string, number>([[context.page.id, 0]]);
    for (const page of context.pages) {
      const level = page.parent ? levels.get(page.parent) : undefined;
      if (level === undefined) continue;
      levels.set(page.id, level + 1);
      if (level >= settings.depth) continue;
      const title = clean(page.snapshot.title).trim() || context.untitled;
      entries.push({ text: title, destination: `page-${page.id}`, depth: level });
      own(page, level + 1, page.snapshot.numberHeadings === true);
    }
  }
  if (entries.length === 0 && settings.title.trim() === "") return null;

  const rows: PdfNode[] = entries.map((entry) => {
    const indent = entry.depth * TOC_INDENT;
    const link = settings.pdfLinks ? { linkToDestination: entry.destination, color: LINK } : {};
    const text = { text: clean(entry.text), ...link };
    if (!settings.pdfPageNumbers) return { ...text, margin: [indent, 0, 0, 2] };
    const width = Math.max(40, context.width - indent - TOC_NUMBER_WIDTH);
    // Dots along the line, under the entry's text, which covers them with the paper's white where it is.
    const leaders = settings.pdfLeaders
      ? [
          {
            canvas: [
              {
                type: "line",
                x1: 0,
                y1: 10,
                x2: width - 4,
                y2: 10,
                lineWidth: 0.8,
                lineColor: DIMMED,
                dash: { length: 0.8, space: 2.5 },
              },
            ],
          },
          { text: [text, "  "], background: "#ffffff", margin: [0, -11, 0, 0] },
        ]
      : [text];
    return {
      columns: [
        { width, stack: leaders },
        { width: TOC_NUMBER_WIDTH, text: { pageReference: entry.destination, text: "" }, alignment: "right" },
      ],
      columnGap: 0,
      margin: [indent, 0, 0, 2],
    };
  });
  const title =
    settings.title.trim() === ""
      ? []
      : [{ text: clean(settings.title.trim()), bold: true, fontSize: 13, margin: [0, 0, 0, 6] }];
  return { stack: [...title, ...rows], margin: [0, 0, 0, 8] };
}

/** A database's rows as a table: a header, then each row, its title linked to its page if it's in the PDF. */
function databaseTable(rows: MarkdownTable, context: Context): PdfNode {
  const header = rows.columns.map((name) => ({ text: clean(name), bold: true, fillColor: "#f1f3f5" }));
  const body = rows.rows.map((row) => [
    {
      text: clean(row.title),
      ...(context.included.has(row.page) ? { linkToDestination: `page-${row.page}`, color: LINK } : {}),
    },
    ...row.cells.map((cell) => ({ text: clean(cell) })),
  ]);
  const widths = rows.columns.map((_, index) => (index === 0 ? "*" : "auto"));
  return table([header, ...body], widths, true);
}

function table(
  body: PdfNode[][],
  widths: (string | number)[],
  header: boolean,
  layout: Record<string, unknown> = {
    hLineWidth: () => 0.5,
    vLineWidth: () => 0.5,
    hLineColor: () => BORDER,
    vLineColor: () => BORDER,
  },
): PdfNode {
  return {
    table: { body, widths, ...(header ? { headerRows: 1, dontBreakRows: true } : {}) },
    layout,
    fontSize: 9.5,
    margin: [0, 2, 0, 10],
  };
}

/** Content in a filled box, as a callout or code. */
function box(content: PdfNode, fill: string): PdfNode {
  return {
    table: { widths: ["*"], body: [[content]] },
    layout: {
      hLineWidth: () => 0,
      vLineWidth: () => 0,
      fillColor: () => fill,
      paddingLeft: () => 8,
      paddingRight: () => 8,
      paddingTop: () => 6,
      paddingBottom: () => 6,
    },
    margin: [0, 2, 0, 8],
  };
}

function checkbox(checked: boolean): string {
  const tick = checked ? '<path d="M2.5 5.2 L4.2 7 L7.5 3" fill="none" stroke="#fff" stroke-width="1.4"/>' : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10" viewBox="0 0 10 10"><rect x="0.5" y="0.5" width="9" height="9" rx="2" fill="${checked ? LINK : "#fff"}" stroke="${checked ? LINK : DIMMED}"/>${tick}</svg>`;
}

/** A block's own colours and alignment. */
function blockLook(block: EditorBlock): Record<string, unknown> {
  const look: Record<string, unknown> = {};
  const text = color(block.props.textColor, "text");
  if (text) look.color = text;
  const background = color(block.props.backgroundColor, "background");
  if (background) look.background = background;
  const alignment = block.props.textAlignment;
  if (alignment === "center" || alignment === "right" || alignment === "justify") look.alignment = alignment;
  return look;
}

function color(name: unknown, kind: "text" | "background"): string | undefined {
  return typeof name === "string" ? COLORS_DEFAULT[name]?.[kind] : undefined;
}

/**
 * Inline content as pdfmake's runs: styled text, links, and links to pages, in the PDF when they're in it. Images in
 * the text go below it (withImages).
 */
function runs(content: unknown, context: BlockContext, inherited: Record<string, unknown> = {}): PdfNode[] {
  if (!Array.isArray(content)) return [];
  return content.flatMap((item: unknown): PdfNode[] => {
    if (typeof item !== "object" || item === null) return [];
    const node = item as { type?: unknown; text?: unknown; styles?: unknown; href?: unknown; content?: unknown };
    if (node.type === "text" && typeof node.text === "string") {
      const text = clean(node.text);
      return text === "" ? [] : [{ text, ...inherited, ...styles((node.styles ?? {}) as Record<string, unknown>) }];
    }
    if (node.type === "link" && typeof node.href === "string") {
      const safe = /^(https?|mailto):/i.test(node.href);
      return runs(node.content, context, {
        ...inherited,
        ...(safe ? { link: node.href } : {}),
        color: LINK,
        decoration: "underline",
      });
    }
    if (node.type === "inlineMath") {
      // A formula in the text as its LaTeX, in Courier: pdfmake puts no pictures within a line.
      const latex = (node as { props?: { latex?: unknown } }).props?.latex;
      if (typeof latex !== "string" || latex.trim() === "") return [];
      return [{ text: clean(latex.trim()), ...inherited, font: "Courier", fontSize: 9.5 }];
    }
    if (node.type === "dueDate") {
      // Its day and time, without Markdown's emoji, which the PDF's fonts don't have.
      const date = (node as { props?: { date?: unknown } }).props?.date;
      if (typeof date !== "string" || !DUE.test(date)) return [];
      return [{ text: dueToMarkdown(date).replace(/^📅 /u, ""), ...inherited, color: "#868e96" }];
    }
    if (node.type === "pageLink") {
      const page = (node as { props?: { page?: unknown } }).props?.page;
      if (typeof page !== "string") return [];
      return [
        {
          text: clean(context.titleOf(page)),
          ...inherited,
          color: LINK,
          ...(context.included.has(page) ? { linkToDestination: `page-${page}` } : {}),
        },
      ];
    }
    return [];
  });
}

function styles(styles: Record<string, unknown>): Record<string, unknown> {
  const look: Record<string, unknown> = {};
  if (styles.bold === true) look.bold = true;
  if (styles.italic === true) look.italics = true;
  const decoration = [styles.underline === true && "underline", styles.strike === true && "lineThrough"].filter(
    Boolean,
  );
  if (decoration.length > 0) look.decoration = decoration;
  if (styles.code === true) Object.assign(look, { font: "Courier", fontSize: 9.5, background: "#f1f3f5" });
  const text = color(styles.textColor, "text");
  if (text) look.color = text;
  const background = color(styles.backgroundColor, "background");
  if (background) look.background = background;
  return look;
}

function plain(content: unknown): string {
  return clean(textOf(content));
}

/**
 * Text the PDF's fonts can show: without emoji (and their joiners and variation selectors), which they have no glyphs
 * for, and with tabs as spaces.
 */
export function clean(text: string): string {
  return text
    .replace(
      /(\p{Emoji_Presentation}|\p{Extended_Pictographic}\p{Variation_Selector})(\p{Variation_Selector}|\p{Emoji_Modifier}|\p{Join_Control}\p{Extended_Pictographic}\p{Variation_Selector}?)*/gu,
      "",
    )
    .replace(/\p{Variation_Selector}|\p{Join_Control}|\p{Regional_Indicator}/gu, "")
    .replace(/\t/g, "    ");
}
