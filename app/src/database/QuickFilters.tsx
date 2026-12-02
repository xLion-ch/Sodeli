import {
  ActionIcon,
  Badge,
  Button,
  Checkbox,
  Group,
  NumberInput,
  Popover,
  ScrollArea,
  SegmentedControl,
  Stack,
  Text,
} from "@mantine/core";
import { DatePickerInput } from "@mantine/dates";
import { IconChevronDown, IconX } from "@tabler/icons-react";
import { type ReactNode, useState } from "react";
import { language, t } from "../i18n";
import { type Column, columnName, columnType } from "./columns";
import { formatDateValue } from "./dates";
import { type QuickFilter, type QuickFilters as Filters, quickActive, quickKind } from "./query";
import { SearchInput } from "../components/SearchInput";

/**
 * Ad-hoc filters, for the visit only, never saved: a button per column, which opens what to filter it by and shows
 * it once set, with a cross that takes it away; Reset takes them all away. `start` goes before them (a calendar's
 * month or week), `end` at the row's end (the search).
 */
export function QuickFilters({
  columns,
  value,
  onChange,
  start,
  end,
}: {
  columns: Column[];
  value: Filters;
  onChange: (value: Filters) => void;
  start?: ReactNode;
  end: ReactNode;
}) {
  const set = (key: string, filter: QuickFilter | null) => {
    const next = { ...value };
    if (filter === null) delete next[key];
    else next[key] = filter;
    onChange(next);
  };
  const any = columns.some((column) => quickActive(value[column.key]));
  return (
    <Group justify="space-between" align="flex-start" gap="xs" wrap="nowrap" data-quick-filters>
      <Group gap="xs" wrap="nowrap" align="flex-start" style={{ minWidth: 0 }}>
        {start}
        <Group gap={4} wrap="wrap" role="group" aria-label={t("quick.label")} style={{ minWidth: 0 }}>
          {columns.map((column) => (
            <QuickFilterButton
              key={column.key}
              column={column}
              filter={value[column.key]}
              onChange={(filter) => set(column.key, filter)}
            />
          ))}
          {any && (
            <Button variant="subtle" color="gray" size="compact-xs" onClick={() => onChange({})}>
              {t("quick.reset")}
            </Button>
          )}
        </Group>
      </Group>
      {end}
    </Group>
  );
}

function nameOf(column: Column): string {
  return columnName(column, t("database.titleColumn")) || t("database.unnamed");
}

function QuickFilterButton({
  column,
  filter,
  onChange,
}: {
  column: Column;
  filter: QuickFilter | undefined;
  onChange: (filter: QuickFilter | null) => void;
}) {
  const [opened, setOpened] = useState(false);
  const active = quickActive(filter);
  const name = nameOf(column);
  return (
    <Group gap={0} wrap="nowrap">
      <Popover opened={opened} onChange={setOpened} position="bottom-start" shadow="md" width={260} trapFocus>
        <Popover.Target>
          <Button
            variant={active ? "light" : "default"}
            color={active ? undefined : "gray"}
            size="compact-xs"
            fw={active ? 500 : 400}
            rightSection={active ? undefined : <IconChevronDown size={12} />}
            onClick={() => setOpened((open) => !open)}
            data-quick-filter={name}
            style={{ maxWidth: 260 }}
          >
            <Text size="xs" inherit truncate>
              {active ? `${name}: ${summary(column, filter)}` : name}
            </Text>
          </Button>
        </Popover.Target>
        <Popover.Dropdown>
          <QuickFilterEditor column={column} filter={filter} onChange={onChange} />
        </Popover.Dropdown>
      </Popover>
      {active && (
        <ActionIcon
          variant="subtle"
          color="gray"
          size="sm"
          aria-label={t("quick.remove", { name })}
          onClick={() => onChange(null)}
        >
          <IconX size={12} />
        </ActionIcon>
      )}
    </Group>
  );
}

/** What a filter set filters by, in a few words. */
function summary(column: Column, filter: QuickFilter): string {
  switch (filter.kind) {
    case "text":
      return `“${filter.text.trim()}”`;
    case "range":
      return filter.min !== null && filter.max !== null
        ? `${filter.min}–${filter.max}`
        : filter.min !== null
          ? `≥ ${filter.min}`
          : `≤ ${filter.max}`;
    case "options": {
      const options = column.kind === "property" ? column.property.options : [];
      const names = filter.ids.map((id) => options.find((option) => option.id === id)?.name || t("database.unnamed"));
      return names.length > 2 ? `${names.slice(0, 2).join(", ")} +${names.length - 2}` : names.join(", ");
    }
    case "dates": {
      const day = (value: string | null) =>
        value === null ? "…" : formatDateValue({ start: value, end: null }, language);
      return `${day(filter.from)} – ${day(filter.to)}`;
    }
    case "flag":
      return columnType(column) === "checkbox"
        ? t(filter.on ? "quick.checked" : "quick.unchecked")
        : t(filter.on ? "quick.some" : "quick.none");
  }
}

/** The popover's fields, by the kind of filter the column takes. */
function QuickFilterEditor({
  column,
  filter,
  onChange,
}: {
  column: Column;
  filter: QuickFilter | undefined;
  onChange: (filter: QuickFilter | null) => void;
}) {
  const name = nameOf(column);
  switch (quickKind(column)) {
    case "text":
      return (
        <SearchInput
          size="xs"
          autoFocus
          label={name}
          placeholder={t("quick.contains")}
          value={filter?.kind === "text" ? filter.text : ""}
          onClear={() => onChange({ kind: "text", text: "" })}
          onChange={(event) => onChange({ kind: "text", text: event.currentTarget.value })}
        />
      );
    case "range": {
      const range = filter?.kind === "range" ? filter : { kind: "range" as const, min: null, max: null };
      const number = (value: string | number) => (typeof value === "number" ? value : null);
      return (
        <Group gap="xs" grow>
          <NumberInput
            size="xs"
            autoFocus
            label={t("quick.from")}
            value={range.min ?? ""}
            onChange={(value) => onChange({ ...range, min: number(value) })}
          />
          <NumberInput
            size="xs"
            label={t("quick.to")}
            value={range.max ?? ""}
            onChange={(value) => onChange({ ...range, max: number(value) })}
          />
        </Group>
      );
    }
    case "options": {
      const options = column.kind === "property" ? column.property.options : [];
      const ids = filter?.kind === "options" ? filter.ids : [];
      if (options.length === 0) {
        return (
          <Text size="xs" c="dimmed">
            {t("quick.noOptions")}
          </Text>
        );
      }
      return (
        <ScrollArea.Autosize mah={260}>
          <Checkbox.Group label={name} value={ids} onChange={(next) => onChange({ kind: "options", ids: next })}>
            <Stack gap={6} mt={6}>
              {options.map((option) => (
                <Checkbox
                  key={option.id}
                  size="xs"
                  value={option.id}
                  label={
                    <Badge color={option.color} variant="light" tt="none" fw={500}>
                      {option.name || t("database.unnamed")}
                    </Badge>
                  }
                />
              ))}
            </Stack>
          </Checkbox.Group>
        </ScrollArea.Autosize>
      );
    }
    case "dates": {
      const dates = filter?.kind === "dates" ? filter : { kind: "dates" as const, from: null, to: null };
      return (
        <DatePickerInput
          size="xs"
          type="range"
          allowSingleDateInRange
          clearable
          label={name}
          popoverProps={{ withinPortal: false }}
          value={[dates.from, dates.to]}
          onChange={([from, to]) => onChange({ kind: "dates", from, to })}
        />
      );
    }
    case "flag": {
      const checkbox = columnType(column) === "checkbox";
      const on = filter?.kind === "flag" ? (filter.on ? "on" : "off") : "";
      return (
        <SegmentedControl
          size="xs"
          fullWidth
          aria-label={name}
          value={on}
          onChange={(value) => onChange({ kind: "flag", on: value === "on" })}
          data={[
            { value: "on", label: t(checkbox ? "quick.checked" : "quick.some") },
            { value: "off", label: t(checkbox ? "quick.unchecked" : "quick.none") },
          ]}
        />
      );
    }
  }
}
