import { Box, Button, Group, Paper, SimpleGrid, Stack, Text, UnstyledButton } from "@mantine/core";
import { IconPlus } from "@tabler/icons-react";
import { useNavigate } from "@tanstack/react-router";
import { PageIcon } from "../components/PageIcon";
import { pageTitle } from "../components/pageTitle";
import { t } from "../i18n";
import { type DatabaseData, type FileRef, isEmpty, type Row } from "../store/databases";
import { usePageRoute } from "../store/viewing";
import { Cell } from "./Cell";
import { ContextMenu } from "../components/ContextMenu";
import { RowMenuItems } from "./TableView";
import { type Column, columnName, valueOf } from "./columns";
import { Thumbnail } from "./FilesCell";
import { useValueDrag } from "./useValueDrag";

const PICTURE = 160;

/**
 * Rows as cards in a grid, each with a large picture: the first of the view's image column, else an empty area. The title opens the row; the shown columns' values follow, read-only, as on a board,
 * and dragging one moves its column.
 */
export function GalleryView({
  data,
  image,
  columns,
  rows,
  editable,
  newRow,
}: {
  data: DatabaseData;
  /** The image column the cards show, if the database has one. */
  image: Column | undefined;
  columns: Column[];
  rows: Row[];
  editable: boolean;
  newRow: () => Promise<string>;
}) {
  const navigate = useNavigate();
  const pageRoute = usePageRoute();
  const valueDrag = useValueDrag(data, editable, "y");
  const open = (row: string) => void navigate(pageRoute(data.database.space, row));
  const others = columns.filter((column) => column.kind !== "title" && column.key !== image?.key);
  return (
    <Stack gap="xs" data-gallery>
      <SimpleGrid cols={{ base: 1, xs: 2, sm: 3, lg: 4 }} spacing="sm">
        {rows.map((row) => {
          const files = image ? valueOf(data, row, image) : null;
          const picture = Array.isArray(files)
            ? (files.find((file) => typeof file === "object") as FileRef)
            : undefined;
          return (
            <ContextMenu key={row.id} items={<RowMenuItems row={row} editable={editable} />}>
              <Paper withBorder radius="md" style={{ overflow: "hidden" }} data-gallery-card={row.title}>
                <UnstyledButton
                  onClick={() => open(row.id)}
                  style={{ display: "block", width: "100%" }}
                  aria-label={pageTitle(row)}
                >
                  <Picture space={row.space} picture={picture} />
                </UnstyledButton>
                <Stack gap={2} p="xs">
                  <UnstyledButton onClick={() => open(row.id)}>
                    <Group gap={6} wrap="nowrap">
                      <PageIcon icon={row.icon} />
                      <Text size="sm" fw={500} truncate c={row.title.trim() === "" ? "dimmed" : undefined}>
                        {pageTitle(row)}
                      </Text>
                    </Group>
                  </UnstyledButton>
                  {others
                    .filter((column) => !isEmpty(valueOf(data, row, column)))
                    .map((column) => (
                      <Box key={column.key} title={columnName(column, "")} {...valueDrag(column)}>
                        <Cell data={data} row={row} column={column} editable={false} imageSize={48} />
                      </Box>
                    ))}
                </Stack>
              </Paper>
            </ContextMenu>
          );
        })}
      </SimpleGrid>
      {editable && (
        <Button
          variant="subtle"
          color="gray"
          size="xs"
          leftSection={<IconPlus size={14} />}
          style={{ alignSelf: "flex-start" }}
          onClick={() => void newRow().then(open)}
        >
          {t("database.newRow")}
        </Button>
      )}
    </Stack>
  );
}

/** A card's picture: an image of the row's, or an empty area. */
function Picture({ space, picture }: { space: string; picture: FileRef | undefined }) {
  if (picture) return <Thumbnail space={space} file={picture} height={PICTURE} width="100%" radius={0} />;
  return <Box h={PICTURE} bg="var(--mantine-color-default-hover)" data-no-picture />;
}
