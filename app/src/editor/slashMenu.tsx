import {
  type Dictionary,
  filterSuggestionItems,
  getPageBreakSlashMenuItems,
  insertOrUpdateBlockForSlashMenu,
} from "@blocknote/core";
import { de, en, fr, it } from "@blocknote/core/locales";
import { type DefaultReactSuggestionItem, getDefaultReactSlashMenuItems } from "@blocknote/react";
import { SuggestionMenu } from "@blocknote/core/extensions";
import {
  type Icon,
  IconBlockquote,
  IconCalendarDue,
  IconCode,
  IconFile,
  IconFileArrowRight,
  IconH1,
  IconH2,
  IconH3,
  IconH4,
  IconH5,
  IconH6,
  IconInfoCircle,
  IconLayoutBottombarCollapse,
  IconLink,
  IconList,
  IconListCheck,
  IconListNumbers,
  IconListTree,
  IconMathFunction,
  IconMovie,
  IconMusic,
  IconPageBreak,
  IconPhoto,
  IconPilcrow,
  IconSeparatorHorizontal,
  IconTable,
  IconPhotoPlus,
} from "@tabler/icons-react";
import { t } from "../i18n";
import { LANGUAGES, type TextId, translate } from "../i18n/texts";
import { FILE_BLOCKS, type FileBlock } from "../store/serverConfig";
import { DUE_TRIGGER } from "./dueMenu";
import { pickInlineImage } from "./inlineImageInsert";
import { insertInlineMath } from "./math";
import type { Schema } from "./schema";

/**
 * The slash menu's blocks, for what typing "/" and a few letters of one finds: BlockNote's own for the blocks in the
 * schema, in the editor's language, without its emoji picker (which is off) or the file blocks the server doesn't
 * offer (`fileBlocks`, from its config.php), each found by its name in every language the app speaks, the callout beside the quote, a page break, a table of contents and a link to a page, as a block or in the text, beside the divider, a due date with the check list, and a new database, inline, where the editor can make one.
 */
export function slashMenuItems(
  editor: Schema["BlockNoteEditor"],
  fileBlocks: readonly FileBlock[],
  createDatabase?: () => Promise<string>,
): DefaultReactSuggestionItem[] {
  const left = new Set([
    editor.dictionary.slash_menu.emoji.title,
    ...FILE_BLOCKS.filter((block) => !fileBlocks.includes(block)).map(
      (block) => editor.dictionary.slash_menu[block].title,
    ),
  ]);
  const items = getDefaultReactSlashMenuItems(editor)
    .filter((item) => !left.has(item.title))
    .map(withEveryLanguage);
  const quote = items.findIndex((item) => item.title === editor.dictionary.slash_menu.quote.title);
  const callout: DefaultReactSuggestionItem = {
    title: t("editor.callout"),
    subtext: t("editor.calloutText"),
    aliases: inEveryLanguage("editor.callout", "editor.calloutAliases"),
    group: items[quote]?.group,
    icon: <IconInfoCircle size={18} stroke={1.75} />,
    onItemClick: () => void insertOrUpdateBlockForSlashMenu(editor, { type: "callout" }),
  };
  insertAfter(items, quote, callout);
  const divider = items.findIndex((item) => item.title === editor.dictionary.slash_menu.divider.title);
  // BlockNote's own, which its default items leave out.
  for (const item of getPageBreakSlashMenuItems(editor))
    insertAfter(items, divider, withEveryLanguage({ ...item, group: items[divider]?.group }));
  insertAfter(items, divider, {
    title: t("editor.toc"),
    subtext: t("editor.tocText"),
    aliases: inEveryLanguage("editor.toc", "editor.tocAliases"),
    group: items[divider]?.group,
    icon: <IconListTree size={18} stroke={1.75} />,
    onItemClick: () => void insertOrUpdateBlockForSlashMenu(editor, { type: "toc" }),
  });
  insertAfter(items, divider, {
    title: t("editor.linkToPage"),
    subtext: t("editor.linkToPageText"),
    aliases: inEveryLanguage("editor.linkToPage", "editor.linkToPageAliases"),
    group: items[divider]?.group,
    icon: <IconFileArrowRight size={18} stroke={1.75} />,
    // The pages, as typing "[[" offers them (linkMenu.tsx).
    onItemClick: () =>
      editor
        .getExtension(SuggestionMenu)
        ?.openSuggestionMenu(LINK_BLOCK_TRIGGER, { deleteTriggerCharacter: true, ignoreQueryLength: true }),
  });
  // A link in the text, as typing "@" offers the pages (linkMenu.tsx).
  insertAfter(items, divider, {
    title: t("editor.inlineLinkToPage"),
    subtext: t("editor.inlineLinkToPageText"),
    aliases: inEveryLanguage("editor.inlineLinkToPage", "editor.inlineLinkToPageAliases"),
    group: items[divider]?.group,
    icon: <IconLink size={18} stroke={1.75} />,
    onItemClick: () =>
      editor
        .getExtension(SuggestionMenu)
        ?.openSuggestionMenu(LINK_TRIGGER, { deleteTriggerCharacter: true, ignoreQueryLength: true }),
  });
  // An image in the text, after the image block, where the server offers those.
  const image = items.findIndex((item) => item.title === editor.dictionary.slash_menu.image.title);
  if (image >= 0) {
    insertAfter(items, image, {
      title: t("editor.inlineImage"),
      subtext: t("editor.inlineImageText"),
      aliases: inEveryLanguage("editor.inlineImage", "editor.inlineImageAliases"),
      group: items[image]?.group,
      icon: <IconPhotoPlus size={18} stroke={1.75} />,
      onItemClick: () => pickInlineImage(editor),
    });
  }
  // A due date, as typing "!" in a task offers them (dueMenu.tsx), in the check list's group.
  const checkList = items.findIndex((item) => item.title === editor.dictionary.slash_menu.check_list.title);
  insertAfter(items, checkList, {
    title: t("editor.dueDate"),
    subtext: t("editor.dueDateText"),
    aliases: inEveryLanguage("editor.dueDate", "editor.dueDateAliases"),
    group: items[checkList]?.group,
    icon: <IconCalendarDue size={18} stroke={1.75} />,
    onItemClick: () =>
      editor
        .getExtension(SuggestionMenu)
        ?.openSuggestionMenu(DUE_TRIGGER, { deleteTriggerCharacter: true, ignoreQueryLength: true }),
  });
  // A formula in the text, after the code block.
  const code = items.findIndex((item) => item.title === editor.dictionary.slash_menu.code_block.title);
  insertAfter(items, code, {
    title: t("editor.inlineMath"),
    subtext: t("editor.inlineMathText"),
    aliases: inEveryLanguage("editor.inlineMath", "editor.inlineMathAliases"),
    group: items[code]?.group,
    icon: <IconMathFunction size={18} stroke={1.75} />,
    onItemClick: () => insertInlineMath(editor),
  });
  insertAfter(items, code, {
    title: t("editor.math"),
    subtext: t("editor.mathText"),
    aliases: inEveryLanguage("editor.math", "editor.mathAliases"),
    group: items[code]?.group,
    icon: <IconMathFunction size={18} stroke={1.75} />,
    onItemClick: () => void insertOrUpdateBlockForSlashMenu(editor, { type: "math" }),
  });
  if (createDatabase) {
    items.push({
      title: t("editor.database"),
      subtext: t("editor.databaseText"),
      aliases: inEveryLanguage("editor.database", "editor.databaseAliases"),
      group: t("editor.databaseGroup"),
      icon: <IconTable size={18} stroke={1.75} />,
      onItemClick: () =>
        void createDatabase().then((database) =>
          insertOrUpdateBlockForSlashMenu(editor, { type: "database", props: { database } }),
        ),
    });
  }
  return items;
}

/** BlockNote's own texts in the app's languages, whose names of its blocks the slash menu finds them by. */
const DICTIONARIES = [en, de, fr, it];

/**
 * One of BlockNote's items, found by its name in every language the app speaks, as well as its own: "/Seite" finds
 * pages in English too, and "/page" in German.
 */
function withEveryLanguage(item: DefaultReactSuggestionItem): DefaultReactSuggestionItem {
  const key = (item as { key?: string }).key as keyof Dictionary["slash_menu"] | undefined;
  if (key === undefined) return item;
  const Symbol = blockIcons[key];
  if (Symbol) item = { ...item, icon: <Symbol size={18} stroke={1.75} /> };
  const names = DICTIONARIES.flatMap((dictionary) => {
    const entry = dictionary.slash_menu[key] as { title: string; aliases?: string[] } | undefined;
    return entry ? [entry.title, ...(entry.aliases ?? [])] : [];
  });
  return { ...item, aliases: unique([...(item.aliases ?? []), ...names]) };
}

/** Tabler's icons for BlockNote's blocks, in place of its own, as the app's other icons are. */
const blockIcons: Partial<Record<keyof Dictionary["slash_menu"], Icon>> = {
  heading: IconH1,
  heading_2: IconH2,
  heading_3: IconH3,
  heading_4: IconH4,
  heading_5: IconH5,
  heading_6: IconH6,
  toggle_heading: IconH1,
  toggle_heading_2: IconH2,
  toggle_heading_3: IconH3,
  quote: IconBlockquote,
  toggle_list: IconLayoutBottombarCollapse,
  numbered_list: IconListNumbers,
  bullet_list: IconList,
  check_list: IconListCheck,
  paragraph: IconPilcrow,
  code_block: IconCode,
  table: IconTable,
  image: IconPhoto,
  video: IconMovie,
  audio: IconMusic,
  file: IconFile,
  divider: IconSeparatorHorizontal,
  page_break: IconPageBreak,
};

/** An item of the app's own, found by its title and aliases in every language. */
function inEveryLanguage(title: TextId, aliases: TextId): string[] {
  return unique(
    LANGUAGES.flatMap((language) => [translate(language, title), ...translate(language, aliases).split(",")]),
  );
}

function unique(names: string[]): string[] {
  return [...new Set(names.map((name) => name.toLocaleLowerCase()))];
}

/** What, typed, offers pages to link to in the text. */
export const LINK_TRIGGER = "@";

/** What, typed, offers pages to link to as a block of its own. */
export const LINK_BLOCK_TRIGGER = "[[";

/** Puts an item after the last of the group the item at `index` is in, so that the group stays together. */
function insertAfter(items: DefaultReactSuggestionItem[], index: number, item: DefaultReactSuggestionItem): void {
  let at = index;
  while (at >= 0 && at + 1 < items.length && items[at + 1]!.group === item.group) at++;
  items.splice(at + 1, 0, item);
}

/** The items for a query, as the menu filters them: by title and aliases. */
export function filterItems(items: DefaultReactSuggestionItem[], query: string): DefaultReactSuggestionItem[] {
  return filterSuggestionItems(items, query);
}
