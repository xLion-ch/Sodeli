import { tableOf } from "../store/tableContent";
import { COLORS_DEFAULT } from "@blocknote/core";
import { headingsOf, textOf } from "../editor/toc";
import type { EditorBlock } from "../store/blocks";
import { DUE, dueToMarkdown } from "../store/due";
import type { Snapshot } from "../store/versions";
import type { MarkdownTable } from "./markdown";

/**
 * Pages as a PDF: pdfmake's document definition, which pdfExport.ts hands to pdfmake on the device. Each page starts on
 * a sheet of its own, with its icon and its title, then its row properties or its database's rows,
 * then its blocks. Headings and titles are the PDF's bookmarks, and a table of contents and links to pages that are in
 * the PDF lead to them. Text is in Roboto (pdfmake's, Latin, Greek and Cyrillic), code in Courier; emoji have no font
 * here, so a page's icon is a picture (`assets.icon`), and other emoji are left out. Colours are BlockNote's light ones.
 */
export type PdfNode = string | PdfNode[] | { [key: string]: unknown };

export interface PdfPage {
  id: string;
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
}

/** A4, with margins of 2 cm. */
const MARGIN = 56;
export const CONTENT_WIDTH = 595.28 - 2 * MARGIN;

const DIMMED = "#868e96";
const BORDER = "#dee2e6";
const LINK = "#1c7ed6";
const CALLOUT: Record<string, string> = { info: "#e7f5ff", tip: "#fff9db", success: "#ebfbee", warning: "#fff5f5" };
const HEADING_SIZE = [20, 16, 14, 12, 11, 11];

export function pdfDocument(options: PdfOptions): Record<string, unknown> {
  const included = new Set(options.pages.map((page) => page.id));
  const context: Context = { ...options, included, depth: 0 };
  return {
    pageSize: "A4",
    pageMargins: [MARGIN, MARGIN, MARGIN, MARGIN],
    info: { title: clean(options.title), creator: "Sodeli" },
    defaultStyle: { font: "Roboto", fontSize: 10.5, lineHeight: 1.25 },
    footer: (current: number, count: number) => ({
      text: `${current} / ${count}`,
      alignment: "center",
      fontSize: 8,
      color: DIMMED,
      margin: [0, 20, 0, 0],
    }),
    // A heading, or a database's title, last on its sheet goes onto the next, with what follows it.
    pageBreakBefore: (node: { headlineLevel?: unknown }, nodes: { getFollowingNodesOnPage: () => unknown[] }) =>
      node.headlineLevel === 1 && nodes.getFollowingNodesOnPage().length === 0,
    content: options.pages.map((page, index) => ({
      stack: pageContent(page, context),
      ...(index > 0 ? { pageBreak: "before" } : {}),
    })),
  };
}

interface Context extends PdfOptions {
  included: Set<string>;
  depth: number;
}

function pageContent(page: PdfPage, context: Context): PdfNode[] {
  const { snapshot } = page;
  const nodes: PdfNode[] = [];
  const icon = snapshot.icon ? context.assets.icon(snapshot.icon) : undefined;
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

function blocks(list: EditorBlock[], context: BlockContext): PdfNode[] {
  const nodes: PdfNode[] = [];
  let number = 0;
  let previous: string | null = null;
  for (const block of list) {
    number = block.type === "numberedListItem" ? (previous === "numberedListItem" ? number + 1 : start(block)) : 0;
    const node = blockNode(block, context, number);
    if (node !== null) nodes.push(node);
    previous = block.type;
  }
  return nodes;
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
      return withChildren(
        {
          text: orBlank(runs(block.content, context)),
          ...look,
          id: `heading-${block.id}`,
          headlineLevel: 1,
          outline: textOf(block.content).trim() !== "",
          outlineParentId: `page-${context.page.id}`,
          outlineText: clean(textOf(block.content)),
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
          canvas: [{ type: "line", x1: 0, y1: 0, x2: CONTENT_WIDTH, y2: 0, lineWidth: 0.75, lineColor: BORDER }],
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
            width: image.width * Math.min(1 / 5, CONTENT_WIDTH / image.width),
            height: image.height * Math.min(1 / 5, CONTENT_WIDTH / image.width),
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
      const toc = tocNode(context.page.snapshot.blocks);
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
    const shown = typeof block.props.previewWidth === "number" ? block.props.previewWidth * 0.75 : CONTENT_WIDTH;
    const alignment = String(block.props.textAlignment ?? "left");
    return {
      stack: [
        picture(image, Math.min(shown, CONTENT_WIDTH), 600, { alignment }),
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

/** The page's headings, as links to them, indented by level. */
function tocNode(pageBlocks: EditorBlock[]): PdfNode | null {
  const headings = headingsOf(pageBlocks);
  if (headings.length === 0) return null;
  return {
    stack: headings.map((heading) => ({
      text: clean(heading.text),
      linkToDestination: `heading-${heading.id}`,
      color: LINK,
      margin: [heading.depth * 14, 0, 0, 2],
    })),
    margin: [0, 0, 0, 8],
  };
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

/** Inline content as pdfmake's runs: styled text, links, and links to pages, in the PDF when they're in it. */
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
