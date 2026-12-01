import {
  FilePanel,
  type FilePanelProps,
  FormattingToolbar,
  type FormattingToolbarProps,
  getFormattingToolbarItems,
  UploadTab,
  useBlockNoteEditor,
  useComponentsContext,
  useDictionary,
  useEditorState,
} from "@blocknote/react";
import { IconDownload } from "@tabler/icons-react";
import { fileIdOf } from "../store/files";
import { filesOf } from "./files";

/**
 * BlockNote's file panel with only its Upload tab: a file comes from this device. Its Embed tab, a file by its URL
 * elsewhere, is left out, since the Content Security Policy shows only the app's own.
 */
export function UploadOnlyFilePanel({ blockId }: FilePanelProps) {
  const dictionary = useDictionary();
  return (
    <FilePanel
      blockId={blockId}
      tabs={[
        { name: dictionary.file_panel.upload.title, tabPanel: <UploadTab blockId={blockId} setLoading={() => {}} /> },
      ]}
    />
  );
}

/** BlockNote's formatting toolbar, with a download button of the app's own for a file's block (FileDownloadButton). */
export function FileFormattingToolbar(props: FormattingToolbarProps) {
  return (
    <FormattingToolbar {...props}>
      {getFormattingToolbarItems(props.blockTypeSelectItems).map((item) =>
        item.key === "fileDownloadButton" ? <FileDownloadButton key={item.key} /> : item,
      )}
    </FormattingToolbar>
  );
}

/**
 * Saves the selected block's file: as a download in a browser, through a save dialog in the desktop app. BlockNote's
 * own opens it in a new window instead, which the desktop app refuses and a browser would show as the app's page.
 */
function FileDownloadButton() {
  const editor = useBlockNoteEditor();
  const files = filesOf(editor);
  const Components = useComponentsContext()!;
  const dictionary = useDictionary();
  const block = useEditorState({
    editor,
    selector: ({ editor }) => {
      const blocks = editor.getSelection()?.blocks ?? [editor.getTextCursorPosition().block];
      const block = blocks.length === 1 ? blocks[0] : undefined;
      const props = block?.props as { url?: unknown; name?: unknown } | undefined;
      return block && fileIdOf(props?.url) !== null
        ? { type: block.type, url: String(props!.url), name: typeof props!.name === "string" ? props!.name : "" }
        : undefined;
    },
  });
  if (!block || !files) return null;
  const tooltips = dictionary.formatting_toolbar.file_download.tooltip as Record<string, string | undefined>;
  const label = tooltips[block.type] ?? tooltips.file ?? "";
  return (
    <Components.FormattingToolbar.Button
      className="bn-button"
      label={label}
      mainTooltip={label}
      icon={<IconDownload size={18} />}
      onClick={() => void files.save(block.url, block.name)}
    />
  );
}
