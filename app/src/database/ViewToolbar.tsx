import {
  ActionIcon,
  Badge,
  Box,
  Button,
  Center,
  ColorSwatch,
  Group,
  Menu,
  NumberInput,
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
  IconLayoutCards,
  IconLayoutKanban,
  IconTable,
  IconPalette,
  IconPhoto,
  IconPlus,
  IconX,
} from "@tabler/icons-react";
import { pageTitle } from "../components/pageTitle";
import { PopoverSheet } from "../components/PopoverSheet";
import { phone } from "../installed";
import { t } from "../i18n";
import type { TextId } from "../i18n/texts";
import { type ReactNode, useState } from "react";
import { addProperty, type DatabaseData, moveColumn, OPTION_COLORS } from "../store/databases";
import { useStore } from "../store/useStore";
import type { ColorRule, Filter, FilterOp, Sort, View } from "../store/views";
import { type Column, columnName, columnType, movableKeys } from "./columns";
import { PropertyEditor } from "./PropertyEditor";
import { OPS, takesValue } from "./query";
import { TYPE_ICONS } from "./types";
import { useColumnDrag } from "./useColumnDrag";

type Change = (
  set: Partial<Pick<View, "filters" | "sorts" | "hidden" | "group" | "date" | "image" | "rowColors" | "phoneTable">>,
) => void;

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
      {phone && view.layout === "table" && (
        <Menu position="bottom-end">
          <Menu.Target>
            <Button
              variant="subtle"
              color="gray"
              size="xs"
              leftSection={view.phoneTable ? <IconTable size={14} /> : <IconLayoutCards size={14} />}
              disabled={!editable}
              data-phone-layout
            >
              {t("database.onPhones")}: {view.phoneTable ? t("database.phoneTable") : t("database.phoneCards")}
            </Button>
          </Menu.Target>
          <Menu.Dropdown>
            {[false, true].map((table) => (
              <Menu.Item
                key={String(table)}
                rightSection={view.phoneTable === table ? <IconCheck size={14} /> : undefined}
                onClick={() => onChange({ phoneTable: table })}
              >
                {table ? t("database.phoneTable") : t("database.phoneCards")}
              </Menu.Item>
            ))}
          </Menu.Dropdown>
        </Menu>
      )}
      <PopoverSheet
        position="bottom-end"
        shadow="md"
        width={420}
        title={t("database.filter")}
        target={
          <Button
            variant={view.filters.length ? "light" : "subtle"}
            color={view.filters.length ? undefined : "gray"}
            size="xs"
            leftSection={<IconFilter size={14} />}
            rightSection={view.filters.length ? <Badge size="xs">{view.filters.length}</Badge> : undefined}
          >
            {t("database.filter")}
          </Button>
        }
      >
        <FilterEditor data={data} filters={view.filters} columns={columns} editable={editable} onChange={onChange} />
      </PopoverSheet>
      <PopoverSheet
        position="bottom-end"
        shadow="md"
        width={340}
        title={t("database.sort")}
        target={
          <Button
            variant={view.sorts.length ? "light" : "subtle"}
            color={view.sorts.length ? undefined : "gray"}
            size="xs"
            leftSection={<IconArrowsSort size={14} />}
            rightSection={view.sorts.length ? <Badge size="xs">{view.sorts.length}</Badge> : undefined}
          >
            {t("database.sort")}
          </Button>
        }
      >
        <SortEditor sorts={view.sorts} columns={columns} editable={editable} onChange={onChange} />
      </PopoverSheet>
      {(view.layout === "table" || view.layout === "list") && (
        <PopoverSheet
          position="bottom-end"
          shadow="md"
          width={460}
          title={t("database.rowColors")}
          target={
            <Button
              variant={view.rowColors.length ? "light" : "subtle"}
              color={view.rowColors.length ? undefined : "gray"}
              size="xs"
              leftSection={<IconPalette size={14} />}
              rightSection={view.rowColors.length ? <Badge size="xs">{view.rowColors.length}</Badge> : undefined}
            >
              {t("database.rowColors")}
            </Button>
          }
        >
          <RowColorEditor
            data={data}
            rules={view.rowColors}
            columns={columns}
            editable={editable}
            onChange={onChange}
          />
        </PopoverSheet>
      )}
      <PopoverSheet
        position="bottom-end"
        shadow="md"
        width={300}
        title={t("database.properties")}
        target={
          <Button
            variant="subtle"
            color="gray"
            size="xs"
            leftSection={<IconEyeOff size={14} />}
            rightSection={view.hidden.length ? <Badge size="xs">{view.hidden.length}</Badge> : undefined}
          >
            {t("database.properties")}
          </Button>
        }
      >
        <ShownColumns data={data} view={view} columns={columns} editable={editable} onChange={onChange} />
      </PopoverSheet>
    </Group>
  );
}

/** A view's filters, and a calendar's (CalendarsDialog), which doesn't count dates from today. */
export function FilterEditor({
  data,
  filters,
  columns,
  editable,
  relative = true,
  onChange,
}: {
  data: DatabaseData;
  filters: Filter[];
  columns: Column[];
  editable: boolean;
  /** Whether dates may count from today: a calendar app wouldn't learn that its events change at midnight. */
  relative?: boolean;
  onChange: Change;
}) {
  return (
    <ConditionList
      data={data}
      conditions={filters}
      columns={columns}
      editable={editable}
      relative={relative}
      texts={{ none: t("database.noFilters"), add: t("database.addFilter"), remove: t("database.removeFilter") }}
      newCondition={() => ({ column: "title", op: "contains", value: null })}
      onChange={(next) => onChange({ filters: next })}
      data-filters
    />
  );
}

/** A table's or a list's rows' colours: conditions, each with its colour, the first a row meets colouring it. */
function RowColorEditor({
  data,
  rules,
  columns,
  editable,
  onChange,
}: {
  data: DatabaseData;
  rules: ColorRule[];
  columns: Column[];
  editable: boolean;
  onChange: Change;
}) {
  return (
    <ConditionList
      data={data}
      conditions={rules}
      columns={columns}
      editable={editable}
      relative
      texts={{
        none: t("database.noRowColors"),
        add: t("database.addRowColor"),
        remove: t("database.removeRowColor"),
      }}
      newCondition={() => ({
        column: "title",
        op: "contains",
        value: null,
        color: OPTION_COLORS[(rules.length + 1) % OPTION_COLORS.length]!,
      })}
      lead={(rule, set) => (
        <Menu position="bottom-start" withinPortal={false}>
          <Menu.Target>
            <ActionIcon
              variant="subtle"
              color="gray"
              size="md"
              disabled={!editable}
              aria-label={t("database.rowColor")}
              data-row-color={rule.color}
            >
              <ColorSwatch size={16} color={`var(--mantine-color-${rule.color}-filled)`} />
            </ActionIcon>
          </Menu.Target>
          <Menu.Dropdown>
            <Group gap={4} p={4} wrap="nowrap" role="radiogroup" aria-label={t("database.rowColor")}>
              {OPTION_COLORS.map((color) => (
                <Menu.Item
                  key={color}
                  p={2}
                  w="auto"
                  role="radio"
                  aria-checked={rule.color === color}
                  aria-label={color}
                  onClick={() => set({ ...rule, color })}
                >
                  <ColorSwatch size={18} color={`var(--mantine-color-${color}-filled)`} style={{ color: "white" }}>
                    {rule.color === color && <IconCheck size={12} />}
                  </ColorSwatch>
                </Menu.Item>
              ))}
            </Group>
          </Menu.Dropdown>
        </Menu>
      )}
      onChange={(next) => onChange({ rowColors: next })}
      data-row-colors
    />
  );
}

/**
 * Conditions on columns, as a view's filters and its rows' colours have them: a column, a condition its type offers,
 * and a value, which a date may count from today; `lead` goes before each.
 */
function ConditionList<T extends Filter>({
  data,
  conditions,
  columns,
  editable,
  relative,
  texts,
  newCondition,
  lead,
  onChange,
  ...rest
}: {
  data: DatabaseData;
  conditions: T[];
  columns: Column[];
  editable: boolean;
  relative: boolean;
  texts: { none: string; add: string; remove: string };
  newCondition: () => T;
  lead?: (condition: T, set: (condition: T) => void) => ReactNode;
  onChange: (conditions: T[]) => void;
} & Record<`data-${string}`, boolean>) {
  const byKey = new Map(columns.map((column) => [column.key, column]));
  const set = (index: number, condition: T) =>
    onChange(conditions.map((other, at) => (at === index ? condition : other)));
  return (
    <Stack gap="xs" {...rest}>
      {conditions.length === 0 && (
        <Text size="xs" c="dimmed">
          {texts.none}
        </Text>
      )}
      {conditions.map((condition, index) => {
        const column = byKey.get(condition.column);
        const ops = column ? OPS[columnType(column)] : [];
        return (
          <Group key={index} gap={4} wrap="nowrap" align="flex-start">
            {lead?.(condition, (next) => set(index, next))}
            <Select
              size="xs"
              w={120}
              aria-label={t("database.filterColumn")}
              data={columns.map((candidate) => ({ value: candidate.key, label: nameOf(candidate) }))}
              value={column ? condition.column : null}
              allowDeselect={false}
              disabled={!editable}
              comboboxProps={IN_PLACE}
              onChange={(key) => {
                const next = key ? byKey.get(key) : undefined;
                if (next) set(index, withValue(condition, { column: next.key, op: OPS[columnType(next)][0]! }));
              }}
            />
            <Select
              size="xs"
              w={130}
              aria-label={t("database.filterOp")}
              data={ops.map((op) => ({ value: op, label: t(`database.op.${op}` as TextId) }))}
              value={ops.includes(condition.op) ? condition.op : null}
              allowDeselect={false}
              disabled={!editable}
              comboboxProps={IN_PLACE}
              onChange={(op) => op && set(index, { ...condition, op: op as FilterOp })}
            />
            {column && takesValue(condition.op) && (
              <ValueInput
                data={data}
                column={column}
                filter={condition}
                editable={editable}
                relative={relative}
                onChange={(value) => set(index, withValue(condition, value))}
              />
            )}
            {editable && (
              <ActionIcon
                variant="subtle"
                color="gray"
                size="md"
                aria-label={texts.remove}
                onClick={() => onChange(conditions.filter((_, at) => at !== index))}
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
          onClick={() => onChange([...conditions, newCondition()])}
        >
          {texts.add}
        </Button>
      )}
    </Stack>
  );
}

/** What a condition's value is: a fixed one, or days from today. */
type ConditionValue = { value: Filter["value"]; relative?: string };

/** A condition with another value (and column or op, where given), its days from today gone unless given. */
function withValue<T extends Filter>(
  condition: T,
  set: Partial<Pick<Filter, "value" | "relative" | "column" | "op">>,
): T {
  const next: T = { ...condition, value: null, ...set };
  if (set.relative === undefined) delete next.relative;
  return next;
}

/** A filter's value, as its column's type takes it. */
function ValueInput({
  data,
  column,
  filter,
  editable,
  relative,
  onChange,
}: {
  data: DatabaseData;
  column: Column;
  filter: Filter;
  editable: boolean;
  relative: boolean;
  onChange: (value: ConditionValue) => void;
}) {
  const { value } = filter;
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
          onChange={(next) => onChange({ value: typeof next === "number" ? next : null })}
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
          onChange={(next) => onChange({ value: next })}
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
          onChange={(next) => onChange({ value: next })}
        />
      );
    }
    case "date":
      return relative ? (
        <DateValueInput filter={filter} editable={editable} onChange={onChange} />
      ) : (
        <DatePickerInput
          {...common}
          value={typeof value === "string" ? value : null}
          popoverProps={IN_PLACE}
          onChange={(day) => onChange({ value: day })}
        />
      );
    default:
      return (
        <TextInput
          {...common}
          value={typeof value === "string" ? value : ""}
          onChange={(event) => onChange({ value: event.currentTarget.value })}
        />
      );
  }
}

/** The ways a date's value is chosen: a day, or days counted from today, those with a number taking it. */
const DATE_MODES = [
  "exact",
  "today",
  "tomorrow",
  "yesterday",
  "daysFromNow",
  "daysAgo",
  "thisWeek",
  "nextWeek",
  "lastWeek",
  "thisMonth",
  "nextMonth",
  "lastMonth",
  "nextDays",
  "pastDays",
] as const;
type DateMode = (typeof DATE_MODES)[number];

const COUNTED: DateMode[] = ["daysFromNow", "daysAgo", "nextDays", "pastDays"];

/** The way a relative date (store/views.ts's RELATIVE) is chosen, and its number of days. */
function modeOf(relative: string | undefined): { mode: DateMode; days: number } {
  const [unit, count] = (relative ?? "").split(":");
  const n = Number(count);
  if (relative === undefined || !Number.isInteger(n)) return { mode: "exact", days: 7 };
  switch (unit) {
    case "day":
      if (n === 0) return { mode: "today", days: 7 };
      if (n === 1) return { mode: "tomorrow", days: 7 };
      if (n === -1) return { mode: "yesterday", days: 7 };
      return n > 0 ? { mode: "daysFromNow", days: n } : { mode: "daysAgo", days: -n };
    case "week":
      return { mode: n > 0 ? "nextWeek" : n < 0 ? "lastWeek" : "thisWeek", days: 7 };
    case "month":
      return { mode: n > 0 ? "nextMonth" : n < 0 ? "lastMonth" : "thisMonth", days: 7 };
    case "next":
      return { mode: "nextDays", days: n };
    default:
      return { mode: "pastDays", days: n };
  }
}

/** A relative date for a way of choosing it, with a number of days where it takes one; undefined for a fixed day. */
function relativeOf(mode: DateMode, days: number): string | undefined {
  const n = Math.max(0, Math.min(9999, Math.round(days)));
  const tokens: Record<DateMode, string | undefined> = {
    exact: undefined,
    today: "day:0",
    tomorrow: "day:1",
    yesterday: "day:-1",
    daysFromNow: `day:${n}`,
    daysAgo: `day:${-n}`,
    thisWeek: "week:0",
    nextWeek: "week:1",
    lastWeek: "week:-1",
    thisMonth: "month:0",
    nextMonth: "month:1",
    lastMonth: "month:-1",
    nextDays: `next:${n}`,
    pastDays: `past:${n}`,
  };
  return tokens[mode];
}

/** A date condition's value: a day, or days from today (today, this week, the next 7 days…). */
function DateValueInput({
  filter,
  editable,
  onChange,
}: {
  filter: Filter;
  editable: boolean;
  onChange: (value: ConditionValue) => void;
}) {
  const { mode, days } = modeOf(filter.relative);
  const choose = (next: DateMode, count: number) => {
    const relative = relativeOf(next, count);
    onChange(relative === undefined ? { value: next === mode ? filter.value : null } : { value: null, relative });
  };
  return (
    <Stack gap={4} style={{ flex: 1 }}>
      <Select
        size="xs"
        aria-label={t("database.dateMode")}
        data={DATE_MODES.map((value) => ({ value, label: t(`database.date.${value}` as TextId) }))}
        value={mode}
        allowDeselect={false}
        disabled={!editable}
        comboboxProps={IN_PLACE}
        onChange={(next) => next && choose(next as DateMode, days)}
      />
      {mode === "exact" && (
        <DatePickerInput
          size="xs"
          aria-label={t("database.filterValue")}
          disabled={!editable}
          value={typeof filter.value === "string" ? filter.value : null}
          popoverProps={IN_PLACE}
          onChange={(day) => onChange({ value: day })}
        />
      )}
      {COUNTED.includes(mode) && (
        <NumberInput
          size="xs"
          aria-label={t("database.dateDays")}
          disabled={!editable}
          min={mode === "daysFromNow" || mode === "daysAgo" ? 2 : 1}
          max={9999}
          allowDecimal={false}
          allowNegative={false}
          value={days}
          onChange={(next) => typeof next === "number" && choose(mode, next)}
        />
      )}
    </Stack>
  );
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
