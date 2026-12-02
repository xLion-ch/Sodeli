import { useCallback } from "react";
import { spaceName } from "../components/spaceName";
import { language, t } from "../i18n";
import { apiServer } from "../store/apiServer";
import { listSpaces } from "../store/spaces";
import { useStore } from "../store/useStore";
import { exportEverything, exportPage } from "./exportPages";
import type { PdfLayout } from "./pdf";
import { exportPdf } from "./pdfExport";
import { saveExport } from "./save";

/** Exporting as Markdown or as PDF, from the local store, and handing the file over (save.ts). */
export function useExport(): {
  page: (space: string, page: string, subpages: boolean) => Promise<void>;
  everything: () => Promise<void>;
  /** A page as a PDF, with its subpages or without, laid out so. It throws when the PDF couldn't be made. */
  pdf: (space: string, page: string, subpages: boolean, layout: PdfLayout) => Promise<void>;
} {
  const store = useStore();
  const texts = {
    untitled: t("pages.untitled"),
    everything: "Sodeli",
    titleColumn: t("database.titleColumn"),
    locale: language,
  };

  const page = useCallback(
    async (space: string, page: string, subpages: boolean) => {
      const file = await exportPage(store, space, page, subpages, texts, apiServer);
      if (file) await saveExport(file);
    },
    // The texts are fixed for the page's life.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [store],
  );

  const everything = useCallback(
    async () => {
      const spaces = (await listSpaces(store)).map((space) => ({ id: space.id, name: spaceName(space) }));
      await saveExport(await exportEverything(store, spaces, texts, apiServer));
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [store],
  );

  const pdf = useCallback(
    async (space: string, page: string, subpages: boolean, layout: PdfLayout) => {
      const file = await exportPdf(store, space, page, subpages, texts, apiServer, layout);
      if (file) await saveExport(file);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [store],
  );

  return { page, everything, pdf };
}
