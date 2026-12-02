import {
  ActionIcon,
  Badge,
  Box,
  Button,
  Center,
  Group,
  Menu,
  NumberInput,
  Popover,
  Select,
  Stack,
  Switch,
  Text,
  TextInput,
  UnstyledButton,
} from "@mantine/core";
import { DatePickerInput } from "@mantine/dates";
import {
  IconArrowLeft,
  IconArrowsSort,
  IconCalendarMonth,
  IconCheck,
  IconEyeOff,
  IconFilter,
  IconGripVertical,
  IconLayoutKanban,
  IconPhoto,
  IconPlus,
  IconX,
} from "@tabler/icons-react";
import { pageTitle } from "../components/pageTitle";
import { t } from "../i18n";
import type { TextId } from "../i18n/texts";
import { useState } from "react";
import { addProperty, type DatabaseData, moveColumn } from "../store/databases";
import { useStore } from "../store/useStore";
import type { Filter, FilterOp, Sort, View } from "../store/views";
import { type Column, columnName, columnType, movableKeys } from "./columns";
import { PropertyEditor } from "./PropertyEditor";
import { OPS, takesValue } from "./query";
import { TYPE_ICONS } from "./types";
import { useColumnDrag } from "./useColumnDrag";

type Change = (set: Partial<Pick<View, "filters" | "sorts" | "hidden" | "group" | "date" | "image">>) => void;

const IN_PLACE = { withinPortal: false } as const;

function nameOf(column: Column): string {
  return columnName(column, t("database.titleColumn")) || t("database.unnamed");
}

/**
 * The property a layout goes by, as a button like the filters' and the sorts', with its name: a board's grouping, a
 * calendar's date, a gallery's image. It opens a menu of the properties it may be.
 */
function ColumnPicker({
  label,
  icon: Icon,
  columns,
  value,
  editable,
  onChange,
}: {
  label: string;
  icon: typeof IconPhoto;
  columns: Column[];
  value: string;
  editable: boolean;
  onChange: (key: string) => void;
}) {
  const current = columns.find((column) => column.key === value) ?? columns[0]!;
  return (
    <Menu position="bottom-end">
      <Menu.Target>
        <Button
          variant="subtle"
          color="gray"
          size="xs"
          leftSection={<Icon size={14} />}
          disabled={!editable}
          aria-label={`${label}: ${nameOf(current)}`}
          data-column-picker={label}
        >
          {label}: {nameOf(current)}
        </Button>
      </Menu.Target>
      <Menu.Dropdown>
        {columns.map((column) => (
          <Menu.Item
            key={column.key}
            rightSection={column.key === current.key ? <IconCheck size={14} /> : undefined}
            onClick={() => onChange(column.key)}
          >
            {nameOf(column)}
          </Menu.Item>
        ))}
      </Menu.Dropdown>
    </Menu>
  );
}

/** A view's filters, sorts and shown columns, and a board's grouping or a calendar's date. */
export function ViewToolbar({
  data,
  view,
  columns,
  editable,
  onChange,
}: {
  data: DatabaseData;
  view: View;
  columns: Column[];
  editable: boolean;
  onChange: Change;
}) {
  const selects = columns.filter((column) => columnType(column) === "select");
  const dates = columns.filter((column) => columnType(column) === "date");
  const images = columns.filter((column) => columnType(column) === "image");
  return (
    <Group gap={4} wrap="wrap">
      {view.layout === "board" && selects.length > 0 && (
        <ColumnPicker
          label={t("database.groupBy")}
          icon={IconLayoutKanban}
          columns={selects}
          value={view.group ?? selects[0]!.key}
          editable={editable}
          onChange={(group) => onChange({ group })}
        />
      )}
      {view.layout === "calendar" && dates.length > 0 && (
        <ColumnPicker
          label={t("database.dateBy")}
          icon={IconCalendarMonth}
          columns={dates}
          value={view.date ?? dates[0]!.key}
          editable={editable}
          onChange={(date) => onChange({ date })}
        />
      )}
      {view.layout === "gallery" && images.length > 0 && (
        <ColumnPicker
          label={t("database.imageBy")}
          icon={IconPhoto}
          columns={images}
          value={view.image ?? images[0]!.key}
          editable={editable}
          onChange={(image) => onChange({ image })}
        />
      )}
      <Popover position="bottom-end" shadow="md" width={420}>
        <Popover.Target>
          <Button
            variant={view.filters.length ? "light" : "subtle"}
            color={view.filters.length ? undefined : "gray"}
            size="xs"
            leftSection={<IconFilter size={14} />}
            rightSection={view.filters.length ? <Badge size="xs">{view.filters.length}</Badge> : undefined}
          >
            {t("database.filter")}
          </Button>
        </Popover.Target>
        <Popover.Dropdown>
          <FilterEditor data={data} filters={view.filters} columns={columns} editable={editable} onChange={onChange} />
        </Popover.Dropdown>
      </Popover>
      <Popover position="bottom-end" shadow="md" width={340}>
        <Popover.Target>
          <Button
            variant={view.sorts.length ? "light" : "subtle"}
            color={view.sorts.length ? undefined : "gray"}
            size="xs"
            leftSection={<IconArrowsSort size={14} />}
            rightSection={view.sorts.length ? <Badge size="xs">{view.sorts.length}</Badge> : undefined}
          >
            {t("database.sort")}
          </Button>
        </Popover.Target>
        <Popover.Dropdown>
          <SortEditor sorts={view.sorts} columns={columns} editable={editable} onChange={onChange} />
        </Popover.Dropdown>
      </Popover>
      <Popover position="bottom-end" shadow="md" width={300}>
        <Popover.Target>
          <Button
            variant="subtle"
            color="gray"
            size="xs"
            leftSection={<IconEyeOff size={14} />}
            rightSection={view.hidden.length ? <Badge size="xs">{view.hidden.length}</Badge> : undefined}
          >
            {t("database.properties")}
          </Button>
        </Popover.Target>
        <Popover.Dropdown>
          <ShownColumns data={data} view={view} columns={columns} editable={editable} onChange={onChange} />
        </Popover.Dropdown>
      </Popover>
    </Group>
  );
}

/** A view's filters, and a calendar's (CalendarsDialog). */
export function FilterEditor({
  data,
  filters,
  columns,
  editable,
  onChange,
}: {
  data: DatabaseData;
  filters: Filter[];
  columns: Column[];
  editable: boolean;
  onChange: Change;
}) {
  const byKey = new Map(columns.map((column) => [column.key, column]));
  const set = (index: number, filter: Filter) =>
    onChange({ filters: filters.map((other, at) => (at === index ? filter : other)) });
  return (
    <Stack gap="xs" data-filters>
      {filters.length === 0 && (
        <Text size="xs" c="dimmed">
          {t("database.noFilters")}
        </Text>
      )}
      {filters.map((filter, index) => {
        const column = byKey.get(filter.column);
        const ops = column ? OPS[columnType(column)] : [];
        return (
          <Group key={index} gap={4} wrap="nowrap" align="flex-start">
            <Select
              size="xs"
              w={120}
              aria-label={t("database.filterColumn")}
              data={columns.map((candidate) => ({ value: candidate.key, label: nameOf(candidate) }))}
              value={column ? filter.column : null}
              allowDeselect={false}
              disabled={!editable}
              comboboxProps={IN_PLACE}
              onChange={(key) => {
                const next = key ? byKey.get(key) : undefined;
                if (next) set(index, { column: next.key, op: OPS[columnType(next)][0]!, value: null });
              }}
            />
            <Select
              size="xs"
              w={130}
              aria-label={t("database.filterOp")}
              data={ops.map((op) => ({ value: op, label: t(`database.op.${op}` as TextId) }))}
              value={ops.includes(filter.op) ? filter.op : null}
              allowDeselect={false}
              disabled={!editable}
              comboboxProps={IN_PLACE}
              onChange={(op) => op && set(index, { ...filter, op: op as FilterOp })}
            />
            {column && takesValue(filter.op) && (
              <ValueInput
                data={data}
                column={column}
                value={filter.value}
                editable={editable}
                onChange={(value) => set(index, { ...filter, value })}
              />
            )}
            {editable && (
              <ActionIcon
                variant="subtle"
                color="gray"
                size="md"
                aria-label={t("database.removeFilter")}
                onClick={() => onChange({ filters: filters.filter((_, at) => at !== index) })}
                style={{ marginLeft: "auto" }}
              >
                <IconX size={14} />
              </ActionIcon>
            )}
          </Group>
        );
      })}
      {editable && (
        <Button
          variant="subtle"
          size="xs"
          leftSection={<IconPlus size={14} />}
          style={{ alignSelf: "flex-start" }}
          onClick={() => onChange({ filters: [...filters, { column: "title", op: "contains", value: null }] })}
        >
          {t("database.addFilter")}
        </Button>
      )}
    </Stack>
  );
}

/** A filter's value, as its column's type takes it. */
function ValueInput({
  data,
  column,
  value,
  editable,
  onChange,
}: {
  data: DatabaseData;
  column: Column;
  value: Filter["value"];
  editable: boolean;
  onChange: (value: Filter["value"]) => void;
}) {
  const common = {
    size: "xs" as const,
    style: { flex: 1 },
    "aria-label": t("database.filterValue"),
    disabled: !editable,
  };
  switch (columnType(column)) {
    case "number":
      return (
        <NumberInput
          {...common}
          value={typeof value === "number" ? value : ""}
          onChange={(next) => onChange(typeof next === "number" ? next : null)}
        />
      );
    case "select":
    case "multiSelect": {
      const options = column.kind === "property" ? column.property.options : [];
      return (
        <Select
          {...common}
          data={options.map((option) => ({ value: option.id, label: option.name || t("database.unnamed") }))}
          value={typeof value === "string" ? value : null}
          comboboxProps={IN_PLACE}
          onChange={onChange}
        />
      );
    }
    case "relation": {
      const other =
        column.kind === "reverse"
          ? column.relation.database
          : column.kind === "property"
            ? column.property.target
            : null;
      const rows = [...data.related.values()].filter((row) => row.parent === other);
      return (
        <Select
          {...common}
          data={rows.map((row) => ({ value: row.id, label: pageTitle(row) }))}
          value={typeof value === "string" ? value : null}
          searchable
          comboboxProps={IN_PLACE}
          onChange={onChange}
        />
      );
    }
    case "date":
      return (
        <DatePickerInput
          {...common}
          value={typeof value === "string" ? value : null}
          popoverProps={IN_PLACE}
          onChange={(day) => onChange(day)}
        />
      );
    default:
      return (
        <TextInput
          {...common}
          value={typeof value === "string" ? value : ""}
          onChange={(event) => onChange(event.currentTarget.value)}
        />
      );
  }
}

function SortEditor({
  sorts,
  columns,
  editable,
  onChange,
}: {
  sorts: Sort[];
  columns: Column[];
  editable: boolean;
  onChange: Change;
}) {
  const set = (index: number, sort: Sort) =>
    onChange({ sorts: sorts.map((other, at) => (at === index ? sort : other)) });
  const unused = columns.find((column) => !sorts.some((sort) => sort.column === column.key));
  return (
    <Stack gap="xs" data-sorts>
      {sorts.length === 0 && (
        <Text size="xs" c="dimmed">
          {t("database.noSorts")}
        </Text>
      )}
      {sorts.map((sort, index) => (
        <Group key={index} gap={4} wrap="nowrap">
          <Select
            size="xs"
            style={{ flex: 1 }}
            aria-label={t("database.sortColumn")}
            data={columns.map((column) => ({ value: column.key, label: nameOf(column) }))}
            value={columns.some((column) => column.key === sort.column) ? sort.column : null}
            allowDeselect={false}
            disabled={!editable}
            comboboxProps={IN_PLACE}
            onChange={(column) => column && set(index, { ...sort, column })}
          />
          <Select
            size="xs"
            w={120}
            aria-label={t("database.sortDirection")}
            data={[
              { value: "asc", label: t("database.ascending") },
              { value: "desc", label: t("database.descending") },
            ]}
            value={sort.direction}
            allowDeselect={false}
            disabled={!editable}
            comboboxProps={IN_PLACE}
            onChange={(direction) => direction && set(index, { ...sort, direction: direction as Sort["direction"] })}
          />
          {editable && (
            <ActionIcon
              variant="subtle"
              color="gray"
              aria-label={t("database.removeSort")}
              onClick={() => onChange({ sorts: sorts.filter((_, at) => at !== index) })}
            >
              <IconX size={14} />
            </ActionIcon>
          )}
        </Group>
      ))}
      {editable && unused && (
        <Button
          variant="subtle"
          size="xs"
          leftSection={<IconPlus size={14} />}
          style={{ alignSelf: "flex-start" }}
          onClick={() => onChange({ sorts: [...sorts, { column: unused.key, direction: "asc" }] })}
        >
          {t("database.addSort")}
        </Button>
      )}
    </Stack>
  );
}

/**
 * The columns a view shows, switched on and off, in their order, which dragging one by its handle changes for every
 * view (moveColumn). The rows' titles are always shown. Where editable, a property's name opens its settings in place
 * of the list, as a table's header does, and new properties are added here too.
 */
function ShownColumns({
  data,
  view,
  columns,
  editable,
  onChange,
}: {
  data: DatabaseData;
  view: View;
  columns: Column[];
  editable: boolean;
  onChange: Change;
}) {
  const store = useStore();
  const [editing, setEditing] = useState<string | null>(null);
  const drag = useColumnDrag(
    movableKeys(columns),
    (key, before, after) => void moveColumn(store, data.database.space, data.database.id, key, before, after),
    "y",
  );
  // A property deleted from its settings goes back to the list.
  const edited = columns.find((column) => column.key === editing && column.kind !== "title");
  if (edited) {
    return (
      <Stack gap="xs" data-property-settings>
        <Group gap={4} wrap="nowrap">
          <ActionIcon
            variant="subtle"
            color="gray"
            size="sm"
            aria-label={t("database.backToProperties")}
            onClick={() => setEditing(null)}
          >
            <IconArrowLeft size={14} />
          </ActionIcon>
          <Text size="sm" fw={500} truncate>
            {nameOf(edited)}
          </Text>
        </Group>
        <PropertyEditor data={data} column={edited} />
      </Stack>
    );
  }
  const add = async () => setEditing(await addProperty(store, data.database.space, data.database.id, "", "text"));
  return (
    <Stack gap={2}>
      {columns.map((column) => {
        const movable = editable && column.kind !== "reverse";
        const Icon = TYPE_ICONS[column.kind === "title" ? "title" : columnType(column)];
        const label = (
          <Group gap={6} wrap="nowrap" style={{ minWidth: 0 }}>
            <Icon size={14} style={{ flex: "none", opacity: 0.6 }} />
            <Text size="sm" truncate data-property-name>
              {nameOf(column)}
            </Text>
          </Group>
        );
        return (
          <Group
            key={column.key}
            gap={4}
            wrap="nowrap"
            py={2}
            {...(movable ? drag.targetProps(column.key) : {})}
            style={{ boxShadow: drag.dropLine(column.key) }}
          >
            <Center
              w={16}
              c="dimmed"
              aria-label={movable ? t("database.moveProperty", { name: nameOf(column) }) : undefined}
              style={{ cursor: movable ? "grab" : undefined, visibility: movable ? undefined : "hidden" }}
              {...(movable ? drag.sourceProps(column.key) : {})}
            >
              <IconGripVertical size={14} />
            </Center>
            {editable && column.kind !== "title" ? (
              <UnstyledButton
                px={4}
                py={2}
                aria-label={t("database.propertySettings", { name: nameOf(column) })}
                onClick={() => setEditing(column.key)}
                className="sodeli-property-row"
                style={{ flex: 1, minWidth: 0, borderRadius: "var(--mantine-radius-sm)" }}
              >
                {label}
              </UnstyledButton>
            ) : (
              <Box px={4} py={2} style={{ flex: 1, minWidth: 0 }}>
                {label}
              </Box>
            )}
            <Switch
              size="xs"
              aria-label={t("database.showProperty", { name: nameOf(column) })}
              checked={column.kind === "title" || !view.hidden.includes(column.key)}
              disabled={!editable || column.kind === "title"}
              onChange={(event) =>
                onChange({
                  hidden: event.currentTarget.checked
                    ? view.hidden.filter((key) => key !== column.key)
                    : [...view.hidden, column.key],
                })
              }
            />
          </Group>
        );
      })}
      {columns.length === 1 && (
        <Text size="xs" c="dimmed">
          {t("database.noProperties")}
        </Text>
      )}
      {editable && (
        <Button
          variant="subtle"
          color="gray"
          size="xs"
          mt={4}
          leftSection={<IconPlus size={14} />}
          style={{ alignSelf: "flex-start" }}
          onClick={() => void add()}
        >
          {t("database.addProperty")}
        </Button>
      )}
    </Stack>
  );
}
