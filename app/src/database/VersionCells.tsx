import { Group, Stack, Text } from "@mantine/core";
import { language, t } from "../i18n";
import { type DatabaseData, loadDatabase, type Row } from "../store/databases";
import { getPage } from "../store/pages";
import { useLocalQuery } from "../store/useStore";
import type { Snapshot } from "../store/versions";
import { cellText, type Column, columnName, columnsOf, columnType, valueOf } from "./columns";
import { TYPE_ICONS } from "./types";

/** A row's database as it is now, to read its versions' cells by; null for a page that isn't a row. */
function useRowDatabase(space: string, page: string): DatabaseData | null | undefined {
  return useLocalQuery(
    async (store) => {
      const found = await getPage(store, space, page);
      return found?.parent ? ((await loadDatabase(store, space, found.parent)) ?? null) : null;
    },
    [space, page],
  );
}

function asRow(data: DatabaseData, page: string, snapshot: Snapshot): Row {
  const row = data.rows.find((candidate) => candidate.id === page);
  return {
    ...(row ?? { ...data.database, id: page, parent: data.database.id, kind: "page" }),
    title: snapshot.title,
    cells: snapshot.cells ?? {},
  };
}

function text(data: DatabaseData, column: Column, row: Row): string {
  return cellText(data, column, valueOf(data, row, column), language);
}

/** The properties' own columns: reverse relations are stored in the other database's rows, not in a row's versions. */
function ownColumns(data: DatabaseData): Column[] {
  return columnsOf(data).filter((column) => column.kind === "property");
}

/** A row's properties as a version has them, read only. */
export function VersionCells({ space, page, snapshot }: { space: string; page: string; snapshot: Snapshot }) {
  const data = useRowDatabase(space, page);
  if (!data) return null;
  const row = asRow(data, page, snapshot);
  const columns = ownColumns(data);
  if (columns.length === 0) return null;
  return (
    <Stack gap={2} data-version-cells>
      {columns.map((column) => {
        const Icon = TYPE_ICONS[columnType(column)];
        const value =
          columnType(column) === "checkbox" ? (row.cells[column.key] === true ? "✓" : "") : text(data, column, row);
        return (
          <Group key={column.key} gap="sm" wrap="nowrap" align="flex-start">
            <Group gap={6} wrap="nowrap" w={160} style={{ flex: "none" }}>
              <Icon size={14} style={{ flex: "none", opacity: 0.6 }} />
              <Text size="sm" c="dimmed" truncate>
                {columnName(column, "") || t("database.unnamed")}
              </Text>
            </Group>
            <Text size="sm">{value}</Text>
          </Group>
        );
      })}
    </Stack>
  );
}

/** The cells that changed from one version of a row to the next, each as it was and as it became. */
export function CellChanges({
  space,
  page,
  before,
  after,
  changed,
}: {
  space: string;
  page: string;
  before: Snapshot | null;
  after: Snapshot;
  changed: string[];
}) {
  const data = useRowDatabase(space, page);
  if (!data || changed.length === 0) return null;
  const was = asRow(data, page, before ?? { ...after, cells: {} });
  const is = asRow(data, page, after);
  const columns = ownColumns(data).filter((column) => changed.includes(column.key));
  return (
    <>
      {columns.map((column) => (
        <Text key={column.key} size="sm" data-cell-change={columnName(column, "")}>
          {t("history.cellChanged", {
            name: columnName(column, "") || t("database.unnamed"),
            before: text(data, column, was) || "—",
            after: text(data, column, is) || "—",
          })}
        </Text>
      ))}
    </>
  );
}
