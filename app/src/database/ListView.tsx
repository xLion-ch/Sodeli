import { Box, Button, Group, Stack, Text, UnstyledButton } from "@mantine/core";
import { IconPlus } from "@tabler/icons-react";
import { useNavigate } from "@tanstack/react-router";
import { usePageRoute } from "../store/viewing";
import { PageIcon } from "../components/PageIcon";
import { pageTitle } from "../components/pageTitle";
import { t } from "../i18n";
import { type DatabaseData, type OptionColor, type Row } from "../store/databases";
import { Cell } from "./Cell";
import { ContextMenu } from "../components/ContextMenu";
import { rowBackground } from "./query";
import { RowMenuItems } from "./TableView";
import { type Column, columnName } from "./columns";
import { shownValues, useFocusHold, useValueDrag } from "./useValueDrag";

/**
 * Rows as a list of pages, each with the values it has (a checkbox even unticked), opening the row by its title. A
 * value is edited in place, and dragging it moves its column.
 */
export function ListView({
  data,
  columns,
  rows,
  colors,
  editable,
  newRow,
}: {
  data: DatabaseData;
  columns: Column[];
  rows: Row[];
  /** The rows' colours, by id, for those the view colours. */
  colors?: Map<string, OptionColor>;
  editable: boolean;
  newRow: () => Promise<string>;
}) {
  const navigate = useNavigate();
  const pageRoute = usePageRoute();
  const valueDrag = useValueDrag(data, editable, "x");
  const hold = useFocusHold();
  const open = (row: string) => void navigate(pageRoute(data.database.space, row));
  return (
    <Stack gap={0} data-list>
      {rows.map((row) => {
        const shown = shownValues(data, row, columns, hold);
        return (
          <ContextMenu key={row.id} items={<RowMenuItems row={row} editable={editable} />}>
            <Group
              gap="md"
              wrap="nowrap"
              py={6}
              px={4}
              data-list-row={row.title}
              data-row-color={colors?.get(row.id)}
              {...shown.props}
              style={{
                borderBottom: "1px solid var(--mantine-color-default-border)",
                ...rowBackground(colors?.get(row.id)),
              }}
            >
              <UnstyledButton onClick={() => open(row.id)} style={{ flex: 1, minWidth: 0 }}>
                <Group gap={6} wrap="nowrap">
                  <PageIcon icon={row.icon} />
                  <Text size="sm" fw={500} truncate c={row.title.trim() === "" ? "dimmed" : undefined}>
                    {pageTitle(row)}
                  </Text>
                </Group>
              </UnstyledButton>
              <Group gap="sm" wrap="nowrap" style={{ flex: "none", maxWidth: "60%", overflow: "hidden" }}>
                {shown.columns.map((column) => (
                  <Box key={column.key} title={columnName(column, "")} maw={200} {...valueDrag(column)}>
                    <Cell data={data} row={row} column={column} editable={editable} />
                  </Box>
                ))}
              </Group>
            </Group>
          </ContextMenu>
        );
      })}
      {editable && (
        <Button
          variant="subtle"
          color="gray"
          size="xs"
          mt={4}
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
