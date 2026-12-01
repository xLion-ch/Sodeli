import { ActionIcon, Button, Group, Menu, Modal, Text, Tooltip } from "@mantine/core";
import { IconFileImport, IconFiles, IconFolder } from "@tabler/icons-react";
import { useNavigate } from "@tanstack/react-router";
import { useRef, useState } from "react";
import { t } from "../i18n";
import { importFiles } from "../import/importPages";
import { isMarkdown } from "../import/markdownImport";
import { blockNoteParser } from "../import/parser";
import { useStore } from "../store/useStore";

/**
 * Imports Markdown into the space: .md files, or ZIPs of them in folders, such as Sodeli's own export, or a folder,
 * whose folders become pages as well and whose other files are left out (import/). It reads the files on the device
 * and writes the pages to the local store, then opens the first.
 */
export function ImportButton({ space }: { space: string }) {
  const store = useStore();
  const navigate = useNavigate();
  const input = useRef<HTMLInputElement>(null);
  const folderInput = useRef<HTMLInputElement>(null);
  const [problem, setProblem] = useState<string | null>(null);

  /** A folder's files are named by their paths in it, and only its Markdown is read. */
  const run = async (list: FileList, folder = false) => {
    const files = await Promise.all(
      [...list].map(async (file) => {
        const name = folder && file.webkitRelativePath !== "" ? file.webkitRelativePath : file.name;
        const read = !folder || isMarkdown(name);
        return { name, data: read ? new Uint8Array(await file.arrayBuffer()) : new Uint8Array() };
      }),
    );
    try {
      const first = await importFiles(store, space, files, blockNoteParser());
      if (first === null) setProblem(t("import.nothing"));
      else void navigate({ to: "/spaces/$space/pages/$page", params: { space, page: first } });
    } catch {
      setProblem(t("import.failed"));
    }
  };

  return (
    <>
      <Menu position="bottom-end">
        <Menu.Target>
          <Tooltip label={t("import.title")} withArrow>
            <ActionIcon variant="subtle" color="gray" size="sm" aria-label={t("import.title")}>
              <IconFileImport size={14} />
            </ActionIcon>
          </Tooltip>
        </Menu.Target>
        <Menu.Dropdown>
          <Menu.Item leftSection={<IconFiles size={14} />} onClick={() => input.current?.click()}>
            {t("import.files")}
          </Menu.Item>
          <Menu.Item leftSection={<IconFolder size={14} />} onClick={() => folderInput.current?.click()}>
            {t("import.folder")}
          </Menu.Item>
        </Menu.Dropdown>
      </Menu>
      <input
        ref={input}
        type="file"
        multiple
        accept=".md,.markdown,.zip,text/markdown,application/zip"
        hidden
        data-import-input
        onChange={(event) => {
          const list = event.currentTarget.files;
          if (list && list.length > 0) void run(list);
          event.currentTarget.value = "";
        }}
      />
      <input
        ref={folderInput}
        type="file"
        webkitdirectory=""
        hidden
        data-import-folder-input
        onChange={(event) => {
          const list = event.currentTarget.files;
          if (list && list.length > 0) void run(list, true);
          event.currentTarget.value = "";
        }}
      />
      <Modal opened={problem !== null} onClose={() => setProblem(null)} title={t("import.title")}>
        <Text size="sm">{problem}</Text>
        <Group justify="flex-end" mt="md">
          <Button onClick={() => setProblem(null)}>{t("common.ok")}</Button>
        </Group>
      </Modal>
    </>
  );
}
