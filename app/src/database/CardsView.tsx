import { Box, Button, Group, Paper, Stack, Text, UnstyledButton } from "@mantine/core";
import { IconPlus } from "@tabler/icons-react";
import { useNavigate } from "@tanstack/react-router";
import { ContextMenu } from "../components/ContextMenu";
import { PageIcon } from "../components/PageIcon";
import { pageTitle } from "../components/pageTitle";
import { t } from "../i18n";
import type { DatabaseData, OptionColor, Row } from "../store/databases";
import { usePageRoute } from "../store/viewing";
import { Cell } from "./Cell";
import { type Column, columnName } from "./columns";
import { rowBackground } from "./query";
import { RowMenuItems } from "./TableView";

/** How many of a table's properties a card shows, after the title. */
const CARD_PROPERTIES = 3;

/**
 * A table's rows on a phone, unless its view says otherwise (View's phoneTable): a card each, rather than a table
 * scrolled sideways, with its title, which opens it, and the first few of the properties the view shows, edited in
 * place. The rows' colours, menus and a new row as the table has them.
 */
export function CardsView({
  data,
  columns,
  rows,
  colors,
  editable,
  newRow,
}: {
  data: DatabaseData;
  /** The columns the view shows, the title's included. */
  columns: Column[];
  rows: Row[];
  colors?: Map<string, OptionColor>;
  editable: boolean;
  newRow: () => Promise<string>;
}) {
  const navigate = useNavigate();
  const pageRoute = usePageRoute();
  const open = (row: string) => void navigate(pageRoute(data.database.space, row));
  const properties = columns.filter((column) => column.kind !== "title").slice(0, CARD_PROPERTIES);
  return (
    <Stack gap="xs" data-cards>
      {rows.map((row) => (
        <ContextMenu key={row.id} items={<RowMenuItems row={row} editable={editable} />}>
          <Paper
            withBorder
            p="sm"
            data-card={row.title}
            data-row-color={colors?.get(row.id)}
            style={rowBackground(colors?.get(row.id))}
          >
            <UnstyledButton onClick={() => open(row.id)} style={{ width: "100%" }}>
              <Group gap={6} wrap="nowrap">
                <PageIcon icon={row.icon} />
                <Text fw={500} truncate c={row.title.trim() === "" ? "dimmed" : undefined}>
                  {pageTitle(row)}
                </Text>
              </Group>
            </UnstyledButton>
            {properties.length > 0 && (
              <Box
                mt={6}
                style={{ display: "grid", gridTemplateColumns: "auto 1fr", columnGap: 8, alignItems: "center" }}
              >
                {properties.map((column) => [
                  <Text key={`${column.key}:name`} size="xs" c="dimmed" truncate maw={120} py={6}>
                    {columnName(column, "") || t("database.unnamed")}
                  </Text>,
                  <div key={column.key} style={{ minWidth: 0 }}>
                    <Cell data={data} row={row} column={column} editable={editable} />
                  </div>,
                ])}
              </Box>
            )}
          </Paper>
        </ContextMenu>
      ))}
      {rows.length === 0 && (
        <Text size="sm" c="dimmed" py="xs">
          {t("database.noRows")}
        </Text>
      )}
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
