import {
  BlockNoteSchema,
  createPageBreakBlockSpec,
  defaultBlockSpecs,
  defaultInlineContentSpecs,
} from "@blocknote/core";
import { createCallout } from "./Callout";
import { createCodeBlock } from "./codeBlocks";
import { DueDate } from "./DueDate";
import { createInlineDatabase } from "./InlineDatabase";
import { InlineImage } from "./InlineImage";
import { InlineMath } from "./InlineMath";
import { createMathBlock } from "./MathBlock";
import { createLinkToPage } from "./LinkToPage";
import { PageLink } from "./PageLink";
import { createTableOfContents } from "./TableOfContents";

/**
 * The blocks a page can hold: BlockNote's text blocks, its image, video, audio and file blocks (their files are the
 * app's own, editor/files.ts; config.php names which ones the editor offers), a callout of Sodeli's own, a formula, a table of contents, links to other pages, and inline databases. In their text, besides BlockNote's text and links, links to other
 * pages, tasks' due dates, LaTeX formulas, and images (InlineImage.tsx). Its tables too (their content a `tableContent`: store/tableContent.ts),
 * and its page breaks, a line in the editor where an exported PDF starts a new sheet (export/pdf.ts).
 */
export const schema = BlockNoteSchema.create({
  blockSpecs: {
    paragraph: defaultBlockSpecs.paragraph,
    heading: defaultBlockSpecs.heading,
    bulletListItem: defaultBlockSpecs.bulletListItem,
    numberedListItem: defaultBlockSpecs.numberedListItem,
    checkListItem: defaultBlockSpecs.checkListItem,
    toggleListItem: defaultBlockSpecs.toggleListItem,
    quote: defaultBlockSpecs.quote,
    codeBlock: createCodeBlock(),
    divider: defaultBlockSpecs.divider,
    pageBreak: createPageBreakBlockSpec(),
    table: defaultBlockSpecs.table,
    math: createMathBlock(),
    image: defaultBlockSpecs.image,
    video: defaultBlockSpecs.video,
    audio: defaultBlockSpecs.audio,
    file: defaultBlockSpecs.file,
    callout: createCallout(),
    database: createInlineDatabase(),
    toc: createTableOfContents(),
    linkToPage: createLinkToPage(),
  },
  inlineContentSpecs: {
    ...defaultInlineContentSpecs,
    pageLink: PageLink,
    dueDate: DueDate,
    inlineMath: InlineMath,
    inlineImage: InlineImage,
  },
});

export type Schema = typeof schema;
