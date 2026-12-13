import { BlockNoteView } from "@blocknote/mantine";
import { matches } from "../shortcuts/keys";
import { apple } from "../shortcuts/useShortcut";
import {
  FilePanelController,
  FormattingToolbarController,
  SideMenuController,
  SuggestionMenuController,
  useCreateBlockNote,
  useEditorState,
} from "@blocknote/react";
import { useComputedColorScheme } from "@mantine/core";
import { useNavigate } from "@tanstack/react-router";
import {
  type Ref,
  useCallback,
  useContext,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { createPortal } from "react-dom";
import { OpenInTab } from "../components/useTabs";
import { InlineDatabaseView } from "../database/InlineDatabaseView";
import { loadAccountSettings } from "../store/accountSettings";
import { ImageMenu } from "./ImageMenu";
import { type ImageMenuAt, imageAt } from "./imageCopy";
import { activeReplacements, type Replacement, setReplacements, textReplacements } from "./textReplacements";
import { createDatabase } from "../store/databases";
import { phone } from "../installed";
import { useFileServer, usePageRoute } from "../store/viewing";
import { type BlockState, loadBlocks, toDocument } from "../store/blocks";
import { DEFAULT_CONFIG, isFileBlock, loadServerConfig } from "../store/serverConfig";
import type { LocalStore } from "../store/store";
import { useLocalQuery, useStore } from "../store/useStore";
import { type DueChip, setChipDate, setDueContext } from "./dueDates";
import { DUE_TRIGGER, dueMenuItems, dueMenuOpens } from "./dueMenu";
import { DuePicker } from "./DuePicker";
import { EditorFiles, imagePath, setEditorFiles, setImageOpener } from "./files";
import { FileFormattingToolbar, PhoneFileFormattingToolbar, UploadOnlyFilePanel } from "./fileUi";
import { InlineDatabases, setInlineDatabases } from "./inlineDatabases";
import {
  imageFiles,
  inlineSpotAt,
  inlineSpotAtCursor,
  insertInlineImages,
  takesInlineImages,
} from "./inlineImageInsert";
import { copyLine, cutLine, lineKey, pasteLine } from "./lineClipboard";
import { linkBlockMenuItems, linkMenuItems } from "./linkMenu";
import { inlineMathTyping, leaveInlineMath, mathArrowKeys, type MathChip, setChipLatex, setMathContext } from "./math";
import { KeyboardToolbar } from "./KeyboardToolbar";
import { MathEditor } from "./MathEditor";
import { PageSideMenu, TapSideMenu } from "./blockMenu";
import { codeHighlighting } from "./codeBlocks";
import { textStart } from "./textStart";
import { DICTIONARY, THEMES } from "./look";
import { PageSync, trackOpenPage } from "./pageSync";
import { PageTitles, setLinkContext } from "./pageTitles";
import { type Schema, schema } from "./schema";
import { filterItems, LINK_BLOCK_TRIGGER, LINK_TRIGGER, slashMenuItems } from "./slashMenu";
import { SuggestionList } from "./SuggestionList";
import { headingNumbers, headingsOf, TOC_MAX_DEPTH } from "./toc";
import { setTocContext } from "./tocContext";
import { TocSettingsDialog } from "./TocSettingsDialog";

/**
 * A page's blocks in BlockNote, with its Markdown shortcuts ("# ", "- ", "[] ", "> ", "```", "---"…), a slash menu of
 * the blocks (slashMenu.tsx), "@" for links to other pages in the text and "[[" for a block linking to one (linkMenu.tsx), "!" in a task for its due date (dueMenu.tsx), `$…$` for a formula (math.ts), and files added by the slash menu, pasting or
 * dropping them (files.ts): an image pasted or dropped into a line with text goes into it (InlineImage.tsx). Checked tasks hide, with what's nested in them, while the account's preferences say so. They load from the local store as the page opens; then every change goes into the
 * store, and every change in the store from elsewhere comes into the editor (pageSync.ts).
 */
/** Puts the cursor into the page: at the start of its content, or on an empty line at its end. */
export type EditorFocus = (at?: "start" | "end") => void;

export function PageEditor({
  space,
  page,
  editable,
  focus,
  numberHeadings = false,
  hideDone = false,
}: {
  space: string;
  page: string;
  editable: boolean;
  /** Set to move the cursor to the start of the content, as Enter in the title does. */
  focus?: Ref<EditorFocus>;
  /** Whether the page numbers its headings (Page's numberHeadings). */
  numberHeadings?: boolean;
  /** Whether done tasks are out of sight: the account's choice for the page (store/completedTasks.ts). */
  hideDone?: boolean;
}) {
  const store = useStore();
  const [initial, setInitial] = useState<BlockState>();
  const settings = useLocalQuery(loadAccountSettings, []);
  // Its replacements while typing, the same as long as they say the same.
  const off = JSON.stringify(settings?.replacementsOff ?? []);
  const own = JSON.stringify(settings?.ownReplacements ?? []);
  const replacements = useMemo(
    () => activeReplacements(JSON.parse(off) as string[], JSON.parse(own) as Replacement[]),
    [off, own],
  );

  useEffect(() => {
    let current = true;
    void loadBlocks(store, space, page).then((state) => {
      if (current) setInitial(state);
    });
    return () => {
      current = false;
    };
  }, [store, space, page]);

  return initial ? (
    <Editor
      store={store}
      space={space}
      page={page}
      initial={initial}
      editable={editable}
      focus={focus}
      hideDone={hideDone}
      numberHeadings={numberHeadings}
      replacements={replacements}
    />
  ) : null;
}

function Editor({
  store,
  space,
  page,
  initial,
  editable,
  focus,
  hideDone,
  numberHeadings,
  replacements,
}: {
  store: LocalStore;
  space: string;
  page: string;
  initial: BlockState;
  editable: boolean;
  focus?: Ref<EditorFocus>;
  /** Whether checked tasks are out of sight (look.css). */
  hideDone: boolean;
  numberHeadings: boolean;
  replacements: Replacement[];
}) {
  const colorScheme = useComputedColorScheme("light");
  const fileServer = useFileServer();
  const pageRoute = usePageRoute();
  const [initialDocument] = useState(() => toDocument(initial));
  const [files] = useState(() => new EditorFiles(store, space, fileServer));
  useEffect(() => {
    files.open();
    return () => files.close();
  }, [files]);
  const editor = useCreateBlockNote({
    schema,
    dictionary: DICTIONARY,
    uploadFile: files.upload,
    resolveFileUrl: files.resolve,
    extensions: [inlineMathTyping, mathArrowKeys(), codeHighlighting, textStart, textReplacements()],
    // BlockNote's blocks have the same shape: kind, props and content are stored as the editor gave them.
    initialContent: initialDocument.length > 0 ? (initialDocument as unknown as Schema["PartialBlock"][]) : undefined,
  });
  setEditorFiles(editor, files);
  const [imageMenu, setImageMenu] = useState<ImageMenuAt | null>(null);
  setReplacements(editor, replacements);
  files.attach(editor);
  // Its images open in tabs of their own, where the app has tabs.
  const openImageInTab = useContext(OpenInTab);
  setImageOpener(
    editor,
    openImageInTab
      ? (url) => {
          const path = imagePath(space, url);
          if (path) openImageInTab(path);
        }
      : null,
  );
  // The same list while it says the same, so that the slash menu doesn't load its items again on every write.
  const offered = (useLocalQuery(loadServerConfig, []) ?? DEFAULT_CONFIG).files.blocks.join(",");
  const fileBlocks = useMemo(() => offered.split(",").filter(isFileBlock), [offered]);
  useEffect(() => files.offer(fileBlocks), [files, fileBlocks]);
  const slashItems = useCallback(
    (query: string) =>
      Promise.resolve(
        filterItems(
          slashMenuItems(editor, fileBlocks, () => createDatabase(store, space, page)),
          query,
        ),
      ),
    [editor, fileBlocks, store, space, page],
  );
  // The inline databases' blocks, each filled with its database through a portal from here.
  const [databases] = useState(() => new InlineDatabases());
  setInlineDatabases(editor, databases);
  const slots = useSyncExternalStore(
    (listener) => databases.subscribe(listener),
    () => databases.snapshot(),
  );
  const navigate = useNavigate();
  const openInTab = useContext(OpenInTab);
  // The page links' titles, and opening their pages (pageTitles.ts).
  const [titles] = useState(() => new PageTitles(store, space));
  setLinkContext(editor, {
    titles,
    open: (target, newTab) =>
      newTab && openInTab ? openInTab(`/spaces/${space}/pages/${target}`) : void navigate(pageRoute(space, target)),
  });
  useEffect(() => () => titles.close(), [titles]);

  // The start of the content: the first block's text, or a new paragraph before a first block without any. The end:
  // an empty line at the bottom of the page, the last one if it's that already, else a new one.
  useImperativeHandle(
    focus,
    () =>
      (at = "start") => {
        if (!editor.isEditable) return;
        if (at === "end") {
          const last = editor.document[editor.document.length - 1];
          if (!last) return;
          const empty =
            last.type === "paragraph" &&
            Array.isArray(last.content) &&
            last.content.length === 0 &&
            last.children.length === 0;
          editor.setTextCursorPosition(
            empty ? last : editor.insertBlocks([{ type: "paragraph" }], last, "after")[0]!,
            "end",
          );
          editor.focus();
          return;
        }
        const first = editor.document[0];
        if (!first) return;
        const target = Array.isArray(first.content)
          ? first
          : editor.insertBlocks([{ type: "paragraph" }], first, "before")[0]!;
        editor.setTextCursorPosition(target, "start");
        editor.focus();
      },
    [editor],
  );

  // A due date's picker, opened by its chip (dueDates.ts).
  const [dueChip, setDueChip] = useState<DueChip | null>(null);
  setDueContext(editor, { edit: setDueChip });
  const [mathChip, setMathChip] = useState<MathChip | null>(null);
  setMathContext(editor, { edit: setMathChip });

  // A table of contents' settings, opened by its gear, and what its entries number (tocContext.ts).
  const [tocBlock, setTocBlock] = useState<string | null>(null);
  useEffect(
    () => setTocContext(editor, { openSettings: editable ? setTocBlock : null, numberHeadings }),
    [editor, editable, numberHeadings],
  );
  // The headings' numbers, where the page numbers them: before each, from a style of their own, as the editor's
  // elements are BlockNote's.
  const numbering = useEditorState({
    editor,
    on: "change",
    selector: ({ editor }) => (numberHeadings ? numberingStyle(editor.document) : ""),
  });

  const sync = useRef<PageSync>(null);
  if (sync.current === null) sync.current = new PageSync(store, space, page, initial, editor);

  useEffect(() => {
    const current = sync.current!;
    const untrack = trackOpenPage(current);
    // Changes from elsewhere: another tab, or another device through the sync.
    const unsubscribe = store.subscribe(() => void current.refresh());
    // Saved at once when the page may be closed: IndexedDB finishes what it started. As it goes away, what isn't
    // saved yet goes into a journal too, which the store applies as it next opens (pageSync.ts).
    const hidden = () => {
      if (document.visibilityState === "hidden") void current.flush();
    };
    const leave = () => current.leave();
    window.addEventListener("pagehide", leave);
    document.addEventListener("visibilitychange", hidden);
    return () => {
      unsubscribe();
      window.removeEventListener("pagehide", leave);
      document.removeEventListener("visibilitychange", hidden);
      void current.flush();
      untrack();
    };
  }, [store]);

  return (
    <BlockNoteView
      editor={editor}
      editable={editable}
      className={hideDone ? "sodeli-hide-done" : undefined}
      theme={THEMES[colorScheme]}
      slashMenu={false}
      emojiPicker={false}
      formattingToolbar={false}
      sideMenu={false}
      filePanel={false}
      onChange={() => sync.current!.changed()}
      // Mod+C, Mod+X and Mod+V with nothing selected copy or cut the cursor's line, and paste it above
      // (lineClipboard.ts): in the text, not an inline database's. Before BlockNote's own, which would copy nothing.
      // The keys go through onKeyDownCapture, these through the menus.
      onCopyCapture={(event) => {
        if (!inText(event.target)) return;
        if (copyLine(editor, event.nativeEvent)) event.stopPropagation();
      }}
      onCutCapture={(event) => {
        if (!editable || !inText(event.target)) return;
        if (cutLine(editor, event.nativeEvent)) event.stopPropagation();
      }}
      onPasteCapture={(event) => {
        if (!editable || !inText(event.target)) return;
        // Images pasted into a line with text go into it (InlineImage.tsx); into an empty line, BlockNote's blocks.
        const images = imageFiles(event.clipboardData);
        if (images.length > 0 && takesInlineImages(editor) && inlineSpotAtCursor(editor)) {
          event.preventDefault();
          event.stopPropagation();
          void insertInlineImages(editor, images);
          return;
        }
        if (pasteLine(editor, event.nativeEvent)) event.stopPropagation();
      }}
      onDropCapture={(event) => {
        // The same for images dropped onto a line with text, where they land.
        if (!editable) return;
        const images = imageFiles(event.dataTransfer);
        if (images.length === 0 || !takesInlineImages(editor)) return;
        const at = inlineSpotAt(editor, event.clientX, event.clientY);
        if (at === null) return;
        event.preventDefault();
        event.stopPropagation();
        void insertInlineImages(editor, images, at);
      }}
      onContextMenuCapture={(event) => {
        // An image's own menu, with Copy image (imageMenu.tsx).
        const image = imageAt(event.target);
        if (!image) return;
        event.preventDefault();
        event.stopPropagation();
        setImageMenu({ x: event.clientX, y: event.clientY, image });
      }}
      onKeyDownCapture={(event) => {
        // Tab and Shift+Tab with text selected, over one block or several: they all go in or out, as one would.
        // Mod+C and Mod+X with nothing selected copy or cut the cursor's line (lineClipboard.ts).
        // Mod+Enter ticks or unticks the task at the cursor (src/shortcuts): in the text, not an inline database's.
        if (!editable || !(event.target instanceof HTMLElement) || !event.target.isContentEditable) return;
        const plainTab = event.key === "Tab" && !event.altKey && !event.ctrlKey && !event.metaKey;
        if (plainTab && indentSelection(editor, event.shiftKey)) {
          event.preventDefault();
          event.stopPropagation();
          return;
        }
        const cut = matches("Mod+X", event, apple);
        if ((cut || matches("Mod+C", event, apple)) && lineKey(editor, cut)) {
          event.preventDefault();
          event.stopPropagation();
          return;
        }
        if (!matches("Mod+Enter", event, apple)) return;
        const block = editor.getTextCursorPosition().block;
        if (block.type !== "checkListItem") return;
        event.preventDefault();
        event.stopPropagation();
        editor.updateBlock(block, { props: { checked: !block.props.checked } });
      }}
    >
      <ImageMenu at={imageMenu} onClose={() => setImageMenu(null)} />
      <SideMenuController sideMenu={PageSideMenu} />
      <FormattingToolbarController formattingToolbar={phone ? PhoneFileFormattingToolbar : FileFormattingToolbar} />
      <FilePanelController filePanel={UploadOnlyFilePanel} />
      <SuggestionMenuController triggerCharacter="/" getItems={slashItems} suggestionMenuComponent={SuggestionList} />
      <SuggestionMenuController
        triggerCharacter={LINK_TRIGGER}
        suggestionMenuComponent={SuggestionList}
        getItems={(query) => linkMenuItems(editor, store, space, page, query)}
      />
      <SuggestionMenuController
        triggerCharacter={DUE_TRIGGER}
        suggestionMenuComponent={SuggestionList}
        shouldOpen={dueMenuOpens}
        getItems={(query) => Promise.resolve(dueMenuItems(editor, query))}
      />
      <SuggestionMenuController
        triggerCharacter={LINK_BLOCK_TRIGGER}
        suggestionMenuComponent={SuggestionList}
        getItems={(query) => linkBlockMenuItems(editor, store, space, page, query)}
      />
      {phone && editable && <KeyboardToolbar editor={editor} />}
      {phone && editable && <TapSideMenu />}
      {numbering !== "" && <style>{numbering}</style>}
      {tocBlock !== null && <TocSettingsDialog editor={editor} block={tocBlock} onClose={() => setTocBlock(null)} />}
      {mathChip && (
        <MathEditor
          key={`${mathChip.block}:${mathChip.index}`}
          chip={mathChip}
          onSet={(latex) => setChipLatex(editor, mathChip, latex)}
          onClose={(removed, exit) => {
            setMathChip(null);
            if (mathChip.keyboard) leaveInlineMath(editor, mathChip.keyboard, removed, exit);
          }}
        />
      )}
      {dueChip && (
        <DuePicker
          key={`${dueChip.block}:${dueChip.index}`}
          chip={dueChip}
          onSet={(date) => setChipDate(editor, dueChip, date)}
          onClose={() => setDueChip(null)}
        />
      )}
      {[...slots].map(([block, slot]) =>
        createPortal(
          <InlineDatabaseView space={space} database={slot.database} editable={editable} />,
          slot.element,
          block,
        ),
      )}
    </BlockNoteView>
  );
}

/** A style giving each heading of the page its number (toc.ts's headingNumbers), before its text. */
function numberingStyle(document: Schema["Block"][]): string {
  const numbers = headingNumbers(headingsOf(document as Parameters<typeof headingsOf>[0], TOC_MAX_DEPTH));
  return [...numbers]
    .map(
      ([id, number]) =>
        `.bn-block-outer[data-id="${CSS.escape(id)}"] > .bn-block > [data-content-type="heading"] .bn-inline-content::before{content:${JSON.stringify(`${number}\u00a0\u00a0`)};color:var(--mantine-color-dimmed)}`,
    )
    .join("\n");
}

/** Whether an event is in the page's text, rather than in an inline database's fields. */
function inText(target: EventTarget): boolean {
  return target instanceof HTMLElement && target.isContentEditable;
}

/**
 * Indents (or with `out`, outdents) every block a selection touches, as Tab does at a cursor: BlockNote leaves Tab to
 * its formatting toolbar while text is selected. Not in a code block, whose Tab is its own. Whether it took the key.
 */
function indentSelection(editor: Schema["BlockNoteEditor"], out: boolean): boolean {
  if (editor.prosemirrorState.selection.empty) return false;
  if (editor.getTextCursorPosition().block.type === "codeBlock") return false;
  if (out ? editor.canUnnestBlock() : editor.canNestBlock()) {
    if (out) editor.unnestBlock();
    else editor.nestBlock();
  }
  return true;
}
