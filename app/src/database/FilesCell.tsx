import { ActionIcon, Anchor, Box, Button, FileButton, Group, Image, Stack, Text } from "@mantine/core";
import { IconDownload, IconPaperclip, IconPhoto, IconUpload, IconX } from "@tabler/icons-react";
import { useSpaceFiles, useFileUrl } from "../components/useFileUrl";
import { reportFileProblem } from "../editor/fileProblems";
import { t } from "../i18n";
import type { FileRef } from "../store/databases";
import { addFile, fileProblem, fileUrl } from "../store/files";
import { useStore } from "../store/useStore";

/**
 * An image's or a file's cell: its images as pictures, its files by their names. Where editable, a dropdown adds files
 * from this device (kept here first and uploaded by the sync, as a page's are), and saves or removes them.
 */
export function FilesShown({
  space,
  files,
  images,
  size = 28,
  editable,
}: {
  space: string;
  files: FileRef[];
  images: boolean;
  /** Pictures' height. */
  size?: number;
  /** Whether the cell opens its dropdown: then names aren't links of their own. */
  editable: boolean;
}) {
  if (images) {
    return (
      <Group gap={4} wrap="wrap" data-cell-images>
        {files.map((file) => (
          <Thumbnail key={file.url} space={space} file={file} height={size} />
        ))}
      </Group>
    );
  }
  return (
    <Group gap={8} wrap="wrap" data-cell-files>
      {files.map((file) => (
        <Group key={file.url} gap={4} wrap="nowrap" maw="100%">
          <IconPaperclip size={14} style={{ flex: "none", opacity: 0.6 }} />
          {editable ? (
            <Text size="sm" truncate>
              {file.name || t("files.unnamed")}
            </Text>
          ) : (
            <SaveLink space={space} file={file} />
          )}
        </Group>
      ))}
    </Group>
  );
}

/** A file's name, which saves it. */
function SaveLink({ space, file }: { space: string; file: FileRef }) {
  const files = useSpaceFiles(space);
  return (
    <Anchor component="button" type="button" size="sm" truncate onClick={() => void files.save(file.url, file.name)}>
      {file.name || t("files.unnamed")}
    </Anchor>
  );
}

/** An image, from the device or fetched; a placeholder while it loads, or when it can't be had. */
export function Thumbnail({
  space,
  file,
  height,
  width,
  fit = "cover",
  radius = "sm",
}: {
  space: string;
  file: Pick<FileRef, "url" | "name">;
  height: number | string;
  width?: number | string;
  fit?: "cover" | "contain";
  radius?: "sm" | 0;
}) {
  const shown = useFileUrl(space, file.url);
  if (!shown) {
    return (
      <Box
        h={height}
        w={width ?? height}
        aria-label={file.name}
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: "var(--mantine-color-default-hover)",
          borderRadius: radius === 0 ? 0 : "var(--mantine-radius-sm)",
          flex: "none",
        }}
      >
        <IconPhoto size={14} style={{ opacity: 0.4 }} />
      </Box>
    );
  }
  return (
    <Image
      src={shown}
      alt={file.name}
      h={height}
      w={width ?? "auto"}
      fit={fit}
      radius={radius}
      draggable={false}
      style={{ flex: "none", maxWidth: "100%" }}
    />
  );
}

/** The dropdown's list of the cell's files, each saved or removed, and the button that adds more. */
export function FilesEditor({
  space,
  files,
  images,
  onSave,
}: {
  space: string;
  files: FileRef[];
  images: boolean;
  onSave: (files: FileRef[]) => void;
}) {
  const store = useStore();
  const editorFiles = useSpaceFiles(space);
  const add = async (picked: File[]) => {
    const added: FileRef[] = [];
    for (const file of picked) {
      const problem = await fileProblem(store, file.name, file.size);
      if (problem) {
        reportFileProblem(problem);
        continue;
      }
      added.push({ url: fileUrl(await addFile(store, space, file, file.name)), name: file.name });
    }
    if (added.length > 0) onSave([...files, ...added]);
  };
  return (
    <Stack gap="xs">
      {files.map((file) => (
        <Group key={file.url} gap="xs" wrap="nowrap" data-cell-file={file.name}>
          {images ? (
            <Thumbnail space={space} file={file} height={40} width={56} />
          ) : (
            <IconPaperclip size={14} style={{ flex: "none", opacity: 0.6 }} />
          )}
          <Text size="sm" truncate style={{ flex: 1 }}>
            {file.name || t("files.unnamed")}
          </Text>
          <ActionIcon
            variant="subtle"
            color="gray"
            size="sm"
            aria-label={t("database.saveFile", { name: file.name })}
            onClick={() => void editorFiles.save(file.url, file.name)}
          >
            <IconDownload size={14} />
          </ActionIcon>
          <ActionIcon
            variant="subtle"
            color="gray"
            size="sm"
            aria-label={t("database.removeFile", { name: file.name })}
            onClick={() => onSave(files.filter((other) => other.url !== file.url))}
          >
            <IconX size={14} />
          </ActionIcon>
        </Group>
      ))}
      <FileButton multiple accept={images ? "image/*" : undefined} onChange={(picked) => void add(picked)}>
        {(props) => (
          <Button {...props} variant="light" size="xs" leftSection={<IconUpload size={14} />}>
            {images ? t("database.addImages") : t("database.addFiles")}
          </Button>
        )}
      </FileButton>
    </Stack>
  );
}
