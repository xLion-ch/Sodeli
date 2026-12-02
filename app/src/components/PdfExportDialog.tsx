import {
  Alert,
  Button,
  Group,
  Input,
  Modal,
  SegmentedControl,
  Select,
  Slider,
  Stack,
  Switch,
  Text,
} from "@mantine/core";
import { useLocalStorage } from "@mantine/hooks";
import { IconAlertTriangle } from "@tabler/icons-react";
import { useState } from "react";
import { t } from "../i18n";
import type { TextId } from "../i18n/texts";
import {
  MARGINS,
  type Margins,
  PAPERS,
  type Paper,
  type PdfLayout,
  readLayout,
  SCALE_MAX,
  SCALE_MIN,
} from "../export/pdf";
import { useExport } from "../export/useExport";

/** The PDF's layout as last chosen on this device, and whether it had the subpages. */
interface Choices {
  layout: PdfLayout;
  subpages: boolean;
}

function readChoices(value: unknown): Choices {
  const stored = typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
  return { layout: readLayout(stored.layout), subpages: stored.subpages !== false };
}

const PAPER_NAMES: Record<Paper, string> = { A4: "A4", A3: "A3", A5: "A5", LETTER: "Letter", LEGAL: "Legal" };

/**
 * Exporting a page as a PDF, after choosing how: with its subpages or not, the paper, its orientation and margins, the
 * content's size, and the page numbers, icons and sheets. The choices stay on the device for the next time.
 */
export function PdfExportDialog({
  opened,
  onClose,
  space,
  page,
  hasSubpages,
}: {
  opened: boolean;
  onClose: () => void;
  space: string;
  page: string;
  hasSubpages: boolean;
}) {
  const exporter = useExport();
  const [stored, setStored] = useLocalStorage<unknown>({ key: "sodeli.pdfExport", defaultValue: {} });
  const { layout, subpages } = readChoices(stored);
  const [state, setState] = useState<"busy" | "failed" | null>(null);
  const set = (next: Partial<PdfLayout>) => setStored({ layout: { ...layout, ...next }, subpages });
  const withSubpages = hasSubpages && subpages;

  const close = () => {
    if (state === "busy") return;
    setState(null);
    onClose();
  };
  const run = () => {
    setState("busy");
    exporter.pdf(space, page, withSubpages, layout).then(
      () => {
        setState(null);
        onClose();
      },
      (error: unknown) => {
        console.error(error);
        setState("failed");
      },
    );
  };

  return (
    <Modal opened={opened} onClose={close} title={t("pdf.title")} data-pdf-export>
      <Stack gap="md">
        {hasSubpages && (
          <Switch
            label={t("pdf.subpages")}
            checked={subpages}
            onChange={(event) => setStored({ layout, subpages: event.currentTarget.checked })}
          />
        )}
        <Select
          label={t("pdf.paper")}
          data={PAPERS.map((paper) => ({ value: paper, label: PAPER_NAMES[paper] }))}
          value={layout.paper}
          allowDeselect={false}
          onChange={(paper) => paper && set({ paper: paper as Paper })}
        />
        <Input.Wrapper label={t("pdf.orientation")}>
          <SegmentedControl
            fullWidth
            aria-label={t("pdf.orientation")}
            value={layout.orientation}
            onChange={(orientation) => set({ orientation: orientation as PdfLayout["orientation"] })}
            data={[
              { value: "portrait", label: t("pdf.portrait") },
              { value: "landscape", label: t("pdf.landscape") },
            ]}
          />
        </Input.Wrapper>
        <Input.Wrapper label={t("pdf.margins")}>
          <SegmentedControl
            fullWidth
            aria-label={t("pdf.margins")}
            value={layout.margins}
            onChange={(margins) => set({ margins: margins as Margins })}
            data={MARGINS.map((margins) => ({ value: margins, label: t(`pdf.margins.${margins}` as TextId) }))}
          />
        </Input.Wrapper>
        <Input.Wrapper label={t("pdf.scale")}>
          <Group gap="md" wrap="nowrap" mt={4}>
            <Slider
              style={{ flex: 1 }}
              thumbLabel={t("pdf.scale")}
              min={SCALE_MIN * 100}
              max={SCALE_MAX * 100}
              step={5}
              value={Math.round(layout.scale * 100)}
              label={(value) => `${value} %`}
              marks={[50, 100, 150, 200].map((value) => ({ value }))}
              onChange={(value) => set({ scale: value / 100 })}
            />
            <Text size="sm" w={48} ta="right" data-pdf-scale>
              {Math.round(layout.scale * 100)} %
            </Text>
          </Group>
        </Input.Wrapper>
        <Stack gap="xs">
          <Switch
            label={t("pdf.pageNumbers")}
            checked={layout.pageNumbers}
            onChange={(event) => set({ pageNumbers: event.currentTarget.checked })}
          />
          <Switch
            label={t("pdf.icons")}
            checked={layout.icons}
            onChange={(event) => set({ icons: event.currentTarget.checked })}
          />
          {withSubpages && (
            <Switch
              label={t("pdf.newSheet")}
              checked={layout.newSheet}
              onChange={(event) => set({ newSheet: event.currentTarget.checked })}
            />
          )}
        </Stack>
        {state === "failed" && (
          <Alert color="red" icon={<IconAlertTriangle />}>
            {t("export.pdfFailed")}
          </Alert>
        )}
        <Group justify="flex-end" gap="sm">
          <Button variant="default" onClick={close} disabled={state === "busy"}>
            {t("pdf.cancel")}
          </Button>
          <Button onClick={run} loading={state === "busy"} data-pdf-export-run>
            {t("pdf.export")}
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}
