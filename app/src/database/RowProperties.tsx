import { Button, Group, Stack, Text, UnstyledButton } from "@mantine/core";
import { IconPlus } from "@tabler/icons-react";
import { useState } from "react";
import { PopoverSheet } from "../components/PopoverSheet";
import { t } from "../i18n";
import { addProperty, type DatabaseData, loadDatabase, moveColumn } from "../store/databases";
import { useLocalQuery, useStore } from "../store/useStore";
import { Cell } from "./Cell";
import { type Column, columnName, columnsOf, columnType, movableKeys } from "./columns";
import { PropertyEditor } from "./PropertyEditor";
import { TYPE_ICONS } from "./types";
import { useColumnDrag } from "./useColumnDrag";

/**
 * A row's properties on its page, above its blocks, edited in place as in the database's table, an empty one as a dash. Where editable, a
 * property's name opens its settings, as a column's header does, properties move by dragging them, and new properties
 * are added here too.
 */
export function RowProperties({
  space,
  database,
  row,
  editable,
}: {
  space: string;
  database: string;
  row: string;
  editable: boolean;
}) {
  const store = useStore();
  const [editing, setEditing] = useState<string | null>(null);
  const data = useLocalQuery((store) => loadDatabase(store, space, database), [space, database]);
  const all = data ? columnsOf(data) : [];
  const drag = useColumnDrag(
    movableKeys(all),
    (key, before, after) => void moveColumn(store, space, database, key, before, after),
    "y",
  );
  const current = data?.rows.find((candidate) => candidate.id === row);
  if (!data || !current) return null;
  const columns = all.filter((column) => column.kind !== "title");
  if (columns.length === 0 && !editable) return null;
  const add = async () => setEditing(await addProperty(store, space, database, "", "text"));
  return (
    <Stack gap={2} data-row-properties>
      {columns.map((column) => (
        <Group
          key={column.key}
          gap="sm"
          wrap="nowrap"
          align="flex-start"
          {...(editable && column.kind !== "reverse" ? drag.targetProps(column.key) : {})}
          style={{ boxShadow: drag.dropLine(column.key) }}
        >
          <PropertyName
            handle={editable && column.kind !== "reverse" ? drag.sourceProps(column.key) : undefined}
            data={data}
            column={column}
            editable={editable}
            opened={editing === column.key}
            onOpen={(open) => setEditing(open ? column.key : null)}
          />
          <div style={{ flex: 1, minWidth: 0 }}>
            <Cell data={data} row={current} column={column} editable={editable} imageSize={120} markEmpty />
          </div>
        </Group>
      ))}
      {editable && (
        <Group>
          <Button
            variant="subtle"
            color="gray"
            size="compact-sm"
            fw={400}
            leftSection={<IconPlus size={14} />}
            onClick={() => void add()}
          >
            {t("database.addProperty")}
          </Button>
        </Group>
      )}
    </Stack>
  );
}

/** A property's icon and name, which opens its settings where editable, and drags it. */
function PropertyName({
  data,
  column,
  editable,
  opened,
  onOpen,
  handle,
}: {
  data: DatabaseData;
  column: Column;
  editable: boolean;
  opened: boolean;
  onOpen: (open: boolean) => void;
  /** What makes the name the handle its property is dragged by. */
  handle?: ReturnType<ReturnType<typeof useColumnDrag>["sourceProps"]>;
}) {
  const Icon = TYPE_ICONS[columnType(column)];
  const name = columnName(column, "") || t("database.unnamed");
  const label = (
    <Group gap={6} wrap="nowrap" w={180} py={6} px={4} style={{ flex: "none" }}>
      <Icon size={14} style={{ flex: "none", opacity: 0.6 }} />
      <Text size="sm" c="dimmed" truncate>
        {name}
      </Text>
    </Group>
  );
  if (!editable) return label;
  return (
    <PopoverSheet
      opened={opened}
      onChange={onOpen}
      position="bottom-start"
      shadow="md"
      trapFocus
      title={name}
      target={
        <UnstyledButton
          onClick={() => onOpen(!opened)}
          aria-label={t("database.propertySettings", { name })}
          style={{ borderRadius: "var(--mantine-radius-sm)", flex: "none" }}
          data-property-name
          {...handle}
        >
          {label}
        </UnstyledButton>
      }
    >
      <PropertyEditor data={data} column={column} />
    </PopoverSheet>
  );
}
