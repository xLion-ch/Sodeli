import { Alert, Button, Group, Loader, Modal, Select, Stack, Text, ThemeIcon } from "@mantine/core";
import { IconAlertCircle, IconFile, IconMovie, IconMusic, IconPhoto } from "@tabler/icons-react";
import { useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { api, type TrashedFile } from "../../api/client";
import { formError } from "../../components/formErrors";
import { spaceLabel } from "../../components/spaceName";
import { t } from "../../i18n";
import { formatSize } from "../../i18n/size";
import { timeAgo } from "../../i18n/time";
import { restoreFile, restoreFileToPage } from "../../store/fileRestore";
import { listPages } from "../../store/pages";
import { listSpaces } from "../../store/spaces";
import { useLocalQuery, useStore, useSyncer } from "../../store/useStore";
import { SettingsSection } from "./SettingsSection";

/**
 * The files in the trash of the account's spaces, as the server has them: each restored where it was, as an edit on
 * this device, or deleted now. The server deletes them itself when their time is up.
 */
export function FileTrashSection() {
  const store = useStore();
  const syncer = useSyncer();
  const navigate = useNavigate();
  const spaces = useLocalQuery(listSpaces, []);
  const [files, setFiles] = useState<TrashedFile[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<TrashedFile | null>(null);
  const [picking, setPicking] = useState<TrashedFile | null>(null);
  // Counts up to load the list again.
  const [loads, setLoads] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    api
      .fileTrash(controller.signal)
      .then(({ files }) => {
        setFiles(files);
        setError(null);
      })
      .catch((caught: unknown) => {
        if (!controller.signal.aborted) setError(formError(caught).message);
      });
    return () => controller.abort();
  }, [loads]);

  const space = (id: string) => spaces?.find((candidate) => candidate.id === id);
  const restored = (file: TrashedFile, page: string) => {
    // Out of the list now; out of the server's trash once the edit is pushed.
    setFiles((current) => current?.filter((other) => other !== file) ?? null);
    void syncer.sync("push");
    void navigate({ to: "/spaces/$space/pages/$page", params: { space: file.space, page } });
  };
  const restore = async (file: TrashedFile) => {
    const page = await restoreFile(store, file);
    if (page === null) setPicking(file);
    else restored(file, page);
  };
  const total = files?.reduce((sum, file) => sum + file.size, 0) ?? 0;

  return (
    <SettingsSection id="fileTrash" title={t("fileTrash.title")} text={t("fileTrash.text")}>
      {error && (
        <Alert color="red" icon={<IconAlertCircle />}>
          {error}
        </Alert>
      )}
      {!files && !error && <Loader size="sm" />}
      {files?.length === 0 && (
        <Text size="sm" c="dimmed">
          {t("fileTrash.empty")}
        </Text>
      )}
      {files && files.length > 0 && (
        <Stack gap="sm" data-file-trash>
          <Text size="sm">
            {files.length === 1
              ? t("fileTrash.summaryOne", { size: formatSize(total) })
              : t("fileTrash.summary", { count: files.length, size: formatSize(total) })}
          </Text>
          {files.map((file) => {
            const where = space(file.space);
            const canWrite = where !== undefined && where.role !== "reader";
            return (
              <Group
                key={`${file.space}/${file.id}`}
                justify="space-between"
                wrap="nowrap"
                data-trashed-file={file.name}
              >
                <Group gap="sm" wrap="nowrap" style={{ minWidth: 0 }}>
                  <ThemeIcon variant="light" color="gray" size="lg">
                    <FileIcon type={file.type} />
                  </ThemeIcon>
                  <div style={{ minWidth: 0 }}>
                    <Text size="sm" fw={500} truncate>
                      {file.name}
                    </Text>
                    <Text size="xs" c="dimmed">
                      {[formatSize(file.size), (spaces?.length ?? 0) > 1 && where ? spaceLabel(where) : null]
                        .filter(Boolean)
                        .join(" · ")}
                      {" · "}
                      {t("fileTrash.deletes", { time: timeAgo(file.deletesAt) })}
                    </Text>
                  </div>
                </Group>
                {canWrite && (
                  <Group gap={4} wrap="nowrap">
                    <Button variant="subtle" size="xs" onClick={() => void restore(file)}>
                      {t("fileTrash.restore")}
                    </Button>
                    <Button variant="subtle" color="red" size="xs" onClick={() => setDeleting(file)}>
                      {t("fileTrash.delete")}
                    </Button>
                  </Group>
                )}
              </Group>
            );
          })}
        </Stack>
      )}
      <DeleteModal
        file={deleting}
        onClose={() => setDeleting(null)}
        onDeleted={() => {
          setDeleting(null);
          setLoads((count) => count + 1);
        }}
      />
      <PickPageModal
        file={picking}
        onClose={() => setPicking(null)}
        onRestored={(file, page) => {
          setPicking(null);
          restored(file, page);
        }}
      />
    </SettingsSection>
  );
}

function FileIcon({ type }: { type: string }) {
  if (type.startsWith("image/")) return <IconPhoto size={18} />;
  if (type.startsWith("video/")) return <IconMovie size={18} />;
  if (type.startsWith("audio/")) return <IconMusic size={18} />;
  return <IconFile size={18} />;
}

function DeleteModal({
  file,
  onClose,
  onDeleted,
}: {
  file: TrashedFile | null;
  onClose: () => void;
  onDeleted: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const remove = async () => {
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      await api.deleteFile(file.space, file.id);
      onDeleted();
    } catch (caught) {
      setError(formError(caught).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal opened={file !== null} onClose={onClose} title={t("fileTrash.deleteTitle")} centered>
      <Stack gap="md">
        <Text size="sm">{t("fileTrash.deleteText", { name: file?.name ?? "" })}</Text>
        {error && (
          <Alert color="red" icon={<IconAlertCircle />}>
            {error}
          </Alert>
        )}
        <Group justify="flex-end">
          <Button variant="default" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button color="red" loading={busy} onClick={() => void remove()}>
            {t("fileTrash.delete")}
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}

/** For a file known in no page here: which page it goes into, at its end. */
function PickPageModal({
  file,
  onClose,
  onRestored,
}: {
  file: TrashedFile | null;
  onClose: () => void;
  onRestored: (file: TrashedFile, page: string) => void;
}) {
  const store = useStore();
  const pages = useLocalQuery((store) => (file ? listPages(store, file.space) : Promise.resolve([])), [file]);
  const [page, setPage] = useState<string | null>(null);
  const choices = (pages ?? [])
    .filter((candidate) => !candidate.deleted)
    .map((candidate) => ({ value: candidate.id, label: candidate.title.trim() || t("pages.untitled") }));

  const restore = async () => {
    if (!file || !page) return;
    onRestored(file, await restoreFileToPage(store, file, page));
    setPage(null);
  };

  return (
    <Modal opened={file !== null} onClose={onClose} title={t("fileTrash.pickTitle")} centered>
      <Stack gap="md">
        <Text size="sm">{t("fileTrash.pickText", { name: file?.name ?? "" })}</Text>
        <Select label={t("fileTrash.pickLabel")} data={choices} value={page} onChange={setPage} searchable />
        <Group justify="flex-end">
          <Button variant="default" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button disabled={!page} onClick={() => void restore()}>
            {t("fileTrash.restore")}
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}
