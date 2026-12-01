import { Alert } from "@mantine/core";
import { IconFileAlert } from "@tabler/icons-react";
import { useEffect, useState } from "react";
import { onFileProblem } from "../editor/fileProblems";
import { t } from "../i18n";
import { formatSize } from "../i18n/size";
import type { FileProblem } from "../store/files";

/** Says why the last file added on the page was refused: too large, or no room on the server. */
export function FileProblemAlert() {
  const [problem, setProblem] = useState<FileProblem | null>(null);
  useEffect(() => onFileProblem(setProblem), []);
  if (!problem) return null;
  return (
    <Alert
      color="orange"
      icon={<IconFileAlert />}
      withCloseButton
      closeButtonLabel={t("files.dismiss")}
      onClose={() => setProblem(null)}
      data-file-problem={problem.kind}
    >
      {problem.kind === "too-large"
        ? t("files.tooLarge", { name: problem.name, limit: formatSize(problem.limit) })
        : t("files.noRoom", { name: problem.name, room: formatSize(problem.room) })}
    </Alert>
  );
}
