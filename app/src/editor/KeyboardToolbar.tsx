import { SuggestionMenu } from "@blocknote/core/extensions";
import { useEditorState } from "@blocknote/react";
import { ActionIcon, Group, Paper, ScrollArea, TextInput } from "@mantine/core";
import {
  IconArrowBackUp,
  IconBold,
  IconCheck,
  IconCode,
  IconIndentDecrease,
  IconIndentIncrease,
  IconItalic,
  IconLink,
  IconSlash,
  IconSquareCheck,
  IconStrikethrough,
  IconX,
} from "@tabler/icons-react";
import { TextSelection } from "prosemirror-state";
import { type ReactNode, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { t } from "../i18n";
import { safeArea } from "../safeArea";
import type { Schema } from "./schema";

type Editor = Schema["BlockNoteEditor"];
type Style = "bold" | "italic" | "strike" | "code";

/**
 * A phone's row of buttons above its on-screen keyboard while the page's text has the focus: bold, italic,
 * strikethrough, code, a link, a checkbox, indent, outdent, the slash menu and undo, by BlockNote's own commands, as its
 * shortcuts are. It follows `visualViewport`, which shrinks by the keyboard where the window doesn't, and scrolls
 * sideways when its buttons don't fit. A tap on it keeps the focus in the text; a link's address is typed into it.
 */
export function KeyboardToolbar({ editor }: { editor: Editor }) {
  const focused = useTextFocus(editor);
  // The link's address being typed, and the text it goes on, which the address's field takes the focus from.
  const [link, setLink] = useState<{ url: string; from: number; to: number } | null>(null);
  const bottom = useKeyboardOffset();
  const active = useEditorState({
    editor,
    selector: ({ editor }) => {
      const styles = editor.getActiveStyles();
      const block = editor.getTextCursorPosition().block;
      return {
        bold: styles.bold === true,
        italic: styles.italic === true,
        strike: styles.strike === true,
        code: styles.code === true,
        checkbox: block.type === "checkListItem",
        nest: editor.canNestBlock(),
        unnest: editor.canUnnestBlock(),
      };
    },
  });
  if (!focused && link === null) return null;

  const style = (name: Style) => () => editor.toggleStyles({ [name]: true });
  const editLink = () => {
    const { from, to } = editor.prosemirrorState.selection;
    setLink({ url: editor.getSelectedLinkUrl() ?? "", from, to });
  };
  const setLinkTo = (url: string) => {
    if (!link) return;
    setLink(null);
    const view = editor.prosemirrorView;
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, link.from, link.to)));
    editor.focus();
    const address = url.trim();
    if (address !== "") editor.createLink(address, link.from === link.to ? address : undefined);
  };

  return createPortal(
    <Paper
      role="toolbar"
      aria-label={t("editor.keyboardToolbar")}
      data-keyboard-toolbar
      shadow="sm"
      radius={0}
      withBorder
      // Above the keyboard: the window's foot, less what the keyboard covers of it.
      style={{
        position: "fixed",
        left: 0,
        right: 0,
        bottom,
        zIndex: 150,
        paddingLeft: safeArea.left,
        paddingRight: safeArea.right,
        // Without an on-screen keyboard, as with one plugged in, above the Home indicator.
        paddingBottom: bottom === 0 ? safeArea.bottom : 0,
        borderInline: 0,
        borderBottom: 0,
      }}
      // A tap on a button leaves the focus in the text, where it applies.
      onPointerDown={(event) => {
        if (!(event.target instanceof HTMLInputElement)) event.preventDefault();
      }}
      onMouseDown={(event) => {
        if (!(event.target instanceof HTMLInputElement)) event.preventDefault();
      }}
    >
      {link !== null ? (
        <LinkForm initial={link.url} onSet={setLinkTo} onCancel={() => (setLink(null), editor.focus())} />
      ) : (
        <ScrollArea type="never" scrollbars="x">
          <Group gap={4} p={6} wrap="nowrap">
            <Button label={t("editor.bold")} active={active.bold} onClick={style("bold")}>
              <IconBold />
            </Button>
            <Button label={t("editor.italic")} active={active.italic} onClick={style("italic")}>
              <IconItalic />
            </Button>
            <Button label={t("editor.strikethrough")} active={active.strike} onClick={style("strike")}>
              <IconStrikethrough />
            </Button>
            <Button label={t("editor.code")} active={active.code} onClick={style("code")}>
              <IconCode />
            </Button>
            <Button label={t("editor.link")} onClick={editLink}>
              <IconLink />
            </Button>
            <Button label={t("editor.checkbox")} active={active.checkbox} onClick={() => toggleCheckbox(editor)}>
              <IconSquareCheck />
            </Button>
            <Button label={t("editor.indent")} disabled={!active.nest} onClick={() => editor.nestBlock()}>
              <IconIndentIncrease />
            </Button>
            <Button label={t("editor.outdent")} disabled={!active.unnest} onClick={() => editor.unnestBlock()}>
              <IconIndentDecrease />
            </Button>
            <Button
              label={t("editor.insertBlock")}
              onClick={() =>
                editor
                  .getExtension(SuggestionMenu)
                  ?.openSuggestionMenu("/", { deleteTriggerCharacter: true, ignoreQueryLength: true })
              }
            >
              <IconSlash />
            </Button>
            <Button label={t("editor.undo")} onClick={() => editor.undo()}>
              <IconArrowBackUp />
            </Button>
          </Group>
        </ScrollArea>
      )}
    </Paper>,
    document.body,
  );
}

function Button({
  label,
  active = false,
  disabled = false,
  onClick,
  children,
}: {
  label: string;
  active?: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <ActionIcon
      size={40}
      variant={active ? "light" : "subtle"}
      color={active ? undefined : "gray"}
      aria-label={label}
      aria-pressed={active}
      disabled={disabled}
      onClick={onClick}
      style={{ flex: "none" }}
    >
      {children}
    </ActionIcon>
  );
}

/** The link's address, typed into the toolbar: Enter or the tick sets it on the selection, or the cursor's spot. */
function LinkForm({
  initial,
  onSet,
  onCancel,
}: {
  initial: string;
  onSet: (url: string) => void;
  onCancel: () => void;
}) {
  const [url, setUrl] = useState(initial);
  return (
    <Group
      component="form"
      gap={4}
      p={6}
      wrap="nowrap"
      onSubmit={(event) => {
        event.preventDefault();
        onSet(url);
      }}
    >
      <TextInput
        flex={1}
        type="url"
        inputMode="url"
        autoFocus
        autoCapitalize="none"
        autoCorrect="off"
        placeholder="https://"
        aria-label={t("editor.linkAddress")}
        value={url}
        onChange={(event) => setUrl(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.key === "Escape") onCancel();
        }}
      />
      <ActionIcon type="submit" size={40} variant="light" aria-label={t("editor.linkSet")}>
        <IconCheck />
      </ActionIcon>
      <ActionIcon size={40} variant="subtle" color="gray" aria-label={t("common.cancel")} onClick={onCancel}>
        <IconX />
      </ActionIcon>
    </Group>
  );
}

/** A task's checkbox on the cursor's block, or off again: a check list item turns into a paragraph. */
function toggleCheckbox(editor: Editor): void {
  const block = editor.getTextCursorPosition().block;
  if (block.content === undefined) return;
  editor.updateBlock(block, { type: block.type === "checkListItem" ? "paragraph" : "checkListItem" });
}

/** Whether the page's text has the focus: its own editable element, not an inline database's fields within it. */
function useTextFocus(editor: Editor): boolean {
  const [focused, setFocused] = useState(false);
  useEffect(() => {
    const update = () => {
      const element = document.activeElement;
      const root = editor.domElement;
      setFocused(!!root && element instanceof HTMLElement && element.isContentEditable && root.contains(element));
    };
    update();
    document.addEventListener("focusin", update);
    document.addEventListener("focusout", update);
    return () => {
      document.removeEventListener("focusin", update);
      document.removeEventListener("focusout", update);
    };
  }, [editor]);
  return focused;
}

/**
 * How far the keyboard reaches up from the window's foot, in pixels: where the visual viewport ends above the layout
 * viewport's foot. 0 without a keyboard, or without `visualViewport`.
 */
function useKeyboardOffset(): number {
  const [offset, setOffset] = useState(0);
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const update = () => setOffset(Math.max(0, Math.round(window.innerHeight - viewport.height - viewport.offsetTop)));
    update();
    viewport.addEventListener("resize", update);
    viewport.addEventListener("scroll", update);
    return () => {
      viewport.removeEventListener("resize", update);
      viewport.removeEventListener("scroll", update);
    };
  }, []);
  return offset;
}
