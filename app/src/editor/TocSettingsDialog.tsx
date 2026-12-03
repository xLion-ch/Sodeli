import { useEditorState } from "@blocknote/react";
import { Divider, Modal, Select, Stack, Switch, Text, TextInput } from "@mantine/core";
import { t } from "../i18n";
import type { Schema } from "./schema";
import { TOC_MAX_DEPTH, TOC_TITLE_MAX, type TocSettings, tocSettings } from "./toc";

/**
 * A table of contents' settings, from its gear (TableOfContentsView): what it lists and how, in the page and in a
 * PDF. Each change goes into the block at once, as an edit of the page.
 */
export function TocSettingsDialog({
  editor,
  block,
  onClose,
}: {
  editor: Schema["BlockNoteEditor"];
  block: string;
  onClose: () => void;
}) {
  // The block's props as they are now, as text, which stays the same while they do.
  const props = useEditorState({
    editor,
    on: "change",
    selector: ({ editor }) => {
      const found = editor.getBlock(block);
      return found?.type === "toc" ? JSON.stringify(found.props) : null;
    },
  });
  if (props === null) return null;
  const settings = tocSettings(JSON.parse(props) as Record<string, unknown>);
  const set = (next: Partial<TocSettings>) => editor.updateBlock(block, { props: next });
  return (
    <Modal opened onClose={onClose} title={t("toc.settings")} data-toc-settings>
      <Stack gap="md">
        <TextInput
          label={t("toc.title")}
          placeholder={t("editor.toc")}
          maxLength={TOC_TITLE_MAX}
          defaultValue={settings.title}
          onChange={(event) => set({ title: event.currentTarget.value })}
        />
        <Select
          label={t("toc.depth")}
          description={t("toc.depthHint")}
          data={Array.from({ length: TOC_MAX_DEPTH }, (_, index) => String(index + 1))}
          value={String(settings.depth)}
          allowDeselect={false}
          onChange={(value) => value && set({ depth: Number(value) })}
        />
        <Switch
          label={t("toc.numbered")}
          checked={settings.numbered}
          onChange={(event) => set({ numbered: event.currentTarget.checked })}
        />
        <Divider />
        <Text size="sm" fw={500}>
          {t("toc.pdf")}
        </Text>
        <Switch
          label={t("toc.pdfPageNumbers")}
          checked={settings.pdfPageNumbers}
          onChange={(event) => set({ pdfPageNumbers: event.currentTarget.checked })}
        />
        <Switch
          label={t("toc.pdfLeaders")}
          disabled={!settings.pdfPageNumbers}
          checked={settings.pdfPageNumbers && settings.pdfLeaders}
          onChange={(event) => set({ pdfLeaders: event.currentTarget.checked })}
        />
        <Switch
          label={t("toc.pdfLinks")}
          checked={settings.pdfLinks}
          onChange={(event) => set({ pdfLinks: event.currentTarget.checked })}
        />
        <Switch
          label={t("toc.pdfSubpages")}
          description={t("toc.pdfSubpagesHint")}
          checked={settings.pdfSubpages}
          onChange={(event) => set({ pdfSubpages: event.currentTarget.checked })}
        />
      </Stack>
    </Modal>
  );
}
