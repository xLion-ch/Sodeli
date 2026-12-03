import {
  ActionIcon,
  Anchor,
  Badge,
  Box,
  Button,
  Checkbox,
  Group,
  Popover,
  ScrollArea,
  Stack,
  Switch,
  Text,
  TextInput,
  UnstyledButton,
} from "@mantine/core";
import { DatePicker, type DatesRangeValue, TimeInput } from "@mantine/dates";
import { IconCheck, IconExternalLink, IconPencil, IconPlus } from "@tabler/icons-react";
import { Link } from "@tanstack/react-router";
import { usePageRoute } from "../store/viewing";
import { createContext, memo, type ReactNode, type RefObject, useContext, useEffect, useRef, useState } from "react";
import { PageIcon } from "../components/PageIcon";
import { pageTitle } from "../components/pageTitle";
import { language, t } from "../i18n";
import {
  type CellValue,
  type DatabaseData,
  type DateValue,
  isEmpty,
  newOption,
  type Property,
  type Row,
  setCell,
  setRelated,
  TEXT_MAX,
  updateCell,
  updateProperty,
} from "../store/databases";
import { renamePage, PAGE_TITLE_MAX } from "../store/pages";
import { useStore } from "../store/useStore";
import { type Column, columnName, columnType, relatedRows, valueOf } from "./columns";
import { FilesEditor, FilesShown } from "./FilesCell";
import { compose, dayOf, formatDateValue, hasTime, timeOf } from "./dates";
import { SearchInput } from "../components/SearchInput";

/** Whether the cell's value is empty and shows so, as a dash (Cell's markEmpty). */
const EmptyMark = createContext(false);

/** What an empty value shows where empty values show. */
const DASH = "—";

/**
 * One row's value in one column, shown and, where `editable`, edited in place: in a table, or on the row's page. With
 * `markEmpty`, an empty value shows a dash rather than nothing (a checkbox shows itself).
 */
export function Cell(props: Parameters<typeof CellContent>[0] & { markEmpty?: boolean }) {
  const { markEmpty = false, ...rest } = props;
  const empty =
    markEmpty &&
    props.column.kind !== "title" &&
    columnType(props.column) !== "checkbox" &&
    isEmpty(valueOf(props.data, props.row, props.column));
  return (
    <EmptyMark.Provider value={empty}>
      <CellContent {...rest} />
    </EmptyMark.Provider>
  );
}

function CellContent({
  data,
  row,
  column,
  editable,
  autoFocus = false,
  imageSize,
}: {
  data: DatabaseData;
  row: Row;
  column: Column;
  editable: boolean;
  /** For a new row's title. */
  autoFocus?: boolean;
  /** An image cell's pictures' height. */
  imageSize?: number;
}) {
  const store = useStore();
  const value = valueOf(data, row, column);
  const space = row.space;
  const label = columnName(column, t("database.titleColumn"));

  if (column.kind === "title") {
    return <TitleCell row={row} label={label} editable={editable} autoFocus={autoFocus} />;
  }
  if (column.kind === "reverse") {
    return <RelationCell data={data} row={row} relation={column.relation} reverse editable={editable} label={label} />;
  }
  const property = column.property;
  const save = (next: CellValue) => void setCell(store, space, row.id, property.id, next);
  switch (columnType(column)) {
    case "text":
      return (
        <LiveText
          value={(value as string | null) ?? ""}
          label={label}
          editable={editable}
          max={TEXT_MAX}
          onSave={save}
        />
      );
    case "url":
      return (
        <Group gap={2} wrap="nowrap">
          <LiveText
            value={(value as string | null) ?? ""}
            label={label}
            editable={editable}
            max={TEXT_MAX}
            onSave={save}
          />
          {typeof value === "string" && /^https?:\/\//i.test(value) && (
            <ActionIcon
              component="a"
              href={value}
              target="_blank"
              rel="noreferrer"
              variant="subtle"
              color="gray"
              size="sm"
              aria-label={t("database.openUrl")}
            >
              <IconExternalLink size={14} />
            </ActionIcon>
          )}
        </Group>
      );
    case "number":
      return (
        <LiveText
          value={typeof value === "number" ? String(value) : ""}
          label={label}
          editable={editable}
          max={64}
          align="right"
          inputMode="decimal"
          onSave={(text) => {
            const number = Number(text.trim().replace(",", "."));
            if (text.trim() === "") save(null);
            else if (Number.isFinite(number)) save(number);
          }}
        />
      );
    case "checkbox":
      return <CheckboxCell checked={value === true} editable={editable} label={label} onSave={save} />;
    case "select":
    case "multiSelect":
      return <OptionsCell property={property} value={value} editable={editable} label={label} onSave={save} />;
    case "date":
      return (
        <DateCell
          value={value as DateValue | null}
          editable={editable}
          label={label}
          onSave={save}
          onUpdate={(change) =>
            void updateCell(store, space, row.id, property.id, "date", (current) => change(current as DateValue | null))
          }
        />
      );
    case "image":
    case "file": {
      const files = Array.isArray(value) ? value.filter((file) => typeof file === "object") : [];
      const images = columnType(column) === "image";
      return (
        <DropdownCell
          label={label}
          editable={editable}
          shown={<FilesShown space={space} files={files} images={images} size={imageSize} editable={editable} />}
        >
          <FilesEditor space={space} files={files} images={images} onSave={save} />
        </DropdownCell>
      );
    }
    case "relation":
      return (
        <RelationCell data={data} row={row} relation={property} reverse={false} editable={editable} label={label} />
      );
  }
}

/**
 * A row's title, which opens its page. Where editable, a pencil beside it renames it in place, as a new row's title
 * starts out; Enter, Escape or leaving it stops.
 */
function TitleCell({
  row,
  label,
  editable,
  autoFocus,
}: {
  row: Row;
  label: string;
  editable: boolean;
  autoFocus: boolean;
}) {
  const store = useStore();
  const pageRoute = usePageRoute();
  const [editing, setEditing] = useState(autoFocus && editable);
  // A new row may show before it's known to be the one to name: it starts editing then.
  const [focusAsked, setFocusAsked] = useState(autoFocus);
  if (autoFocus !== focusAsked) {
    setFocusAsked(autoFocus);
    if (autoFocus && editable) setEditing(true);
  }
  if (editing) {
    return (
      <LiveText
        value={row.title}
        label={label}
        editable
        max={PAGE_TITLE_MAX}
        placeholder={t("pages.untitled")}
        autoFocus
        onSave={(title) => void renamePage(store, row.space, row.id, title)}
        onDone={() => setEditing(false)}
      />
    );
  }
  return (
    <Group gap={2} wrap="nowrap" className="sodeli-title-cell">
      <Anchor
        size="sm"
        fw={500}
        c={row.title.trim() === "" ? "dimmed" : "var(--mantine-color-text)"}
        underline="hover"
        py={4}
        truncate
        style={{ flex: 1, minWidth: 0 }}
        data-row-title
        renderRoot={(props) => <Link {...pageRoute(row.space, row.id)} {...props} />}
      >
        {pageTitle(row)}
      </Anchor>
      {editable && (
        <ActionIcon
          variant="subtle"
          color="gray"
          size="sm"
          aria-label={t("database.rename", { title: pageTitle(row) })}
          onClick={() => setEditing(true)}
          data-rename
        >
          <IconPencil size={14} />
        </ActionIcon>
      )}
    </Group>
  );
}

/**
 * Text saved with every keystroke, which takes in a value from elsewhere only while it isn't being edited, so that
 * typing never jumps.
 */
function LiveText({
  value,
  label,
  editable,
  max,
  placeholder,
  align,
  inputMode,
  autoFocus,
  onSave,
  onDone,
}: {
  value: string;
  label: string;
  editable: boolean;
  max: number;
  placeholder?: string;
  align?: "right";
  inputMode?: "decimal";
  autoFocus?: boolean;
  onSave: (value: string) => void;
  /** When editing stops. */
  onDone?: () => void;
}) {
  const empty = useContext(EmptyMark);
  const [text, setText] = useState(value);
  const [stored, setStored] = useState(value);
  const [focused, setFocused] = useState(false);
  if (!focused && value !== stored) {
    setStored(value);
    setText(value);
  }
  return (
    <TextInput
      variant="unstyled"
      size="sm"
      value={text}
      readOnly={!editable}
      maxLength={max}
      placeholder={placeholder ?? (empty ? DASH : undefined)}
      aria-label={label}
      inputMode={inputMode}
      autoFocus={autoFocus}
      onFocus={(event) => {
        setFocused(true);
        // A title being renamed goes on at its end.
        const input = event.currentTarget;
        if (autoFocus) input.setSelectionRange(input.value.length, input.value.length);
      }}
      onBlur={() => {
        setFocused(false);
        onDone?.();
        // A number that didn't parse shows what's stored again.
        setText(value);
      }}
      onChange={(event) => {
        const next = event.currentTarget.value.replace(/\s*\n\s*/g, " ");
        setText(next);
        setStored(next);
        onSave(next);
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === "Escape") event.currentTarget.blur();
      }}
      styles={{ input: { textAlign: align, minHeight: 0, height: "auto", paddingBlock: 4 } }}
      style={{ flex: 1 }}
    />
  );
}

/** A checkbox, which shows its new state at once, before the store has it. */
function CheckboxCell({
  checked,
  editable,
  label,
  onSave,
}: {
  checked: boolean;
  editable: boolean;
  label: string;
  onSave: (value: boolean) => void;
}) {
  const [shown, setShown] = useState(checked);
  const [stored, setStored] = useState(checked);
  if (checked !== stored) {
    setStored(checked);
    setShown(checked);
  }
  return (
    <Checkbox
      checked={shown}
      disabled={!editable}
      aria-label={label}
      my={4}
      onChange={(event) => {
        setShown(event.currentTarget.checked);
        onSave(event.currentTarget.checked);
      }}
    />
  );
}

/** A cell that shows its value, and edits it in a dropdown. */
function DropdownCell({
  label,
  editable,
  shown,
  children,
}: {
  label: string;
  editable: boolean;
  shown: ReactNode;
  children: ReactNode;
}) {
  const [opened, setOpened] = useState(false);
  if (useContext(EmptyMark)) {
    shown = (
      <Text size="sm" c="dimmed" data-empty>
        {DASH}
      </Text>
    );
  }
  if (!editable) return <Box py={4}>{shown}</Box>;
  return (
    <Popover opened={opened} onChange={setOpened} position="bottom-start" width={280} shadow="md" trapFocus>
      <Popover.Target>
        <UnstyledButton
          aria-label={label}
          onClick={() => setOpened((open) => !open)}
          py={4}
          style={{ width: "100%", minHeight: 28 }}
        >
          {shown}
        </UnstyledButton>
      </Popover.Target>
      <Popover.Dropdown>{children}</Popover.Dropdown>
    </Popover>
  );
}

function OptionBadge({ property, id }: { property: Property; id: string }) {
  const option = property.options.find((candidate) => candidate.id === id);
  if (!option) return null;
  return (
    <Badge color={option.color} variant="light" tt="none" fw={500} style={{ maxWidth: "100%" }}>
      {option.name || " "}
    </Badge>
  );
}

/** A select's or multi-select's options: pick one or several, or make a new one by its name. */
function OptionsCell({
  property,
  value,
  editable,
  label,
  onSave,
}: {
  property: Property;
  value: CellValue;
  editable: boolean;
  label: string;
  onSave: (value: CellValue) => void;
}) {
  const store = useStore();
  const [query, setQuery] = useState("");
  const multiple = property.type === "multiSelect";
  const chosen = Array.isArray(value)
    ? value.filter((id) => typeof id === "string")
    : typeof value === "string"
      ? [value]
      : [];
  const matches = property.options.filter((option) => option.name.toLowerCase().includes(query.trim().toLowerCase()));
  const exact = property.options.some((option) => option.name.trim().toLowerCase() === query.trim().toLowerCase());

  const toggle = (id: string) => {
    if (multiple) onSave(chosen.includes(id) ? chosen.filter((other) => other !== id) : [...chosen, id]);
    else onSave(chosen.includes(id) ? null : id);
  };
  const create = async () => {
    const option = newOption(query, property.options);
    await updateProperty(store, property.space, property.id, { options: [...property.options, option] });
    toggle(option.id);
    setQuery("");
  };

  return (
    <DropdownCell
      label={label}
      editable={editable}
      shown={
        <Group gap={4} wrap="wrap">
          {chosen.map((id) => (
            <OptionBadge key={id} property={property} id={id} />
          ))}
        </Group>
      }
    >
      <Stack gap={6}>
        <SearchInput
          size="xs"
          value={query}
          onClear={() => setQuery("")}
          placeholder={t("database.findOrCreate")}
          aria-label={t("database.findOrCreate")}
          onChange={(event) => setQuery(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key !== "Enter") return;
            event.preventDefault();
            if (matches.length === 1) toggle(matches[0]!.id);
            else if (query.trim() !== "" && !exact) void create();
          }}
        />
        <ScrollArea.Autosize mah={240}>
          <Stack gap={2}>
            {matches.map((option) => (
              <UnstyledButton
                key={option.id}
                onClick={() => toggle(option.id)}
                px={6}
                py={4}
                data-option={option.name}
                style={{ borderRadius: "var(--mantine-radius-sm)" }}
              >
                <Group justify="space-between" wrap="nowrap">
                  <OptionBadge property={property} id={option.id} />
                  {chosen.includes(option.id) && <IconCheck size={14} />}
                </Group>
              </UnstyledButton>
            ))}
          </Stack>
        </ScrollArea.Autosize>
        {query.trim() !== "" && !exact && (
          <Button variant="subtle" size="xs" leftSection={<IconPlus size={14} />} onClick={() => void create()}>
            {t("database.createOption", { name: query.trim() })}
          </Button>
        )}
      </Stack>
    </DropdownCell>
  );
}

/** A date: a day, or a range of days, each with a time if wanted. */
function DateCell({
  value,
  editable,
  label,
  onSave,
  onUpdate,
}: {
  value: DateValue | null;
  editable: boolean;
  label: string;
  onSave: (value: CellValue) => void;
  /** A change to the value the store has as it's written: times typed one after the other each keep the other. */
  onUpdate: (change: (current: DateValue | null) => DateValue | null) => void;
}) {
  const withEnd = value?.end != null;
  const withTime = value !== null && hasTime(value.start);
  const startDay = value ? dayOf(value.start) : null;
  const endDay = value?.end ? dayOf(value.end) : null;
  const startTime = value ? timeOf(value.start) : null;
  const endTime = value?.end ? timeOf(value.end) : null;

  const save = (start: string, end: string | null, time: boolean, times = { start: startTime, end: endTime }) =>
    onSave({
      start: compose(start, time ? (times.start ?? "09:00") : null),
      end: end === null ? null : compose(end, time ? (times.end ?? times.start ?? "09:00") : null),
    });

  return (
    <DropdownCell
      label={label}
      editable={editable}
      shown={
        <Text size="sm" truncate>
          {value ? formatDateValue(value, language) : ""}
        </Text>
      }
    >
      <Stack gap="xs">
        {withEnd ? (
          <RangePicker start={startDay} end={endDay} onPicked={(start, end) => save(start, end, withTime)} />
        ) : (
          <DatePicker
            value={startDay}
            onChange={(day) => {
              if (day) save(day, null, withTime);
              else onSave(null);
            }}
          />
        )}
        <Switch
          size="xs"
          label={t("database.endDate")}
          checked={withEnd}
          disabled={value === null}
          onChange={(event) => startDay && save(startDay, event.currentTarget.checked ? startDay : null, withTime)}
        />
        <Switch
          size="xs"
          label={t("database.includeTime")}
          checked={withTime}
          disabled={value === null}
          onChange={(event) => startDay && save(startDay, endDay, event.currentTarget.checked)}
        />
        {withTime && startDay && (
          <Group grow gap="xs">
            <TimeField
              label={t("database.startTime")}
              value={startTime ?? ""}
              onSave={(time) => onUpdate((current) => current && withTimes(current, { start: time }))}
            />
            {endDay && (
              <TimeField
                label={t("database.endTime")}
                value={endTime ?? ""}
                onSave={(time) => onUpdate((current) => (current?.end ? withTimes(current, { end: time }) : current))}
              />
            )}
          </Group>
        )}
        {value !== null && (
          <Button variant="subtle" color="gray" size="xs" onClick={() => onSave(null)}>
            {t("database.clearDate")}
          </Button>
        )}
      </Stack>
    </DropdownCell>
  );
}

/** A date with its start's or its end's time changed, its days and its other time kept. */
function withTimes(value: DateValue, times: { start?: string; end?: string }): DateValue {
  const start = times.start ?? timeOf(value.start) ?? "09:00";
  return {
    ...value,
    start: compose(dayOf(value.start), start),
    end: value.end ? compose(dayOf(value.end), times.end ?? timeOf(value.end) ?? start) : null,
  };
}

/**
 * A time ("HH:mm"), saved whenever it's whole. While it has the focus its input isn't rendered again: React sets an
 * input's type each time it does, and a browser then starts over with the hours or minutes being typed. The saved
 * value comes back to it once it's left.
 */
function TimeField({ label, value, onSave }: { label: string; value: string; onSave: (time: string) => void }) {
  const [focused, setFocused] = useState(false);
  const [shown, setShown] = useState(value);
  if (!focused && shown !== value) setShown(value);
  const save = useRef(onSave);
  useEffect(() => {
    save.current = onSave;
  }, [onSave]);
  return <StillTimeInput key={shown} label={label} value={shown} save={save} onFocus={setFocused} />;
}

/** A time input that renders once, till its key changes. */
const StillTimeInput = memo(
  function StillTimeInput({
    label,
    value,
    save,
    onFocus,
  }: {
    label: string;
    value: string;
    save: RefObject<(time: string) => void>;
    /** Stays the same: the input never gets another. */
    onFocus: (focused: boolean) => void;
  }) {
    return (
      <TimeInput
        size="xs"
        aria-label={label}
        defaultValue={value}
        onFocus={() => onFocus(true)}
        onBlur={() => onFocus(false)}
        onChange={(event) => {
          const time = event.currentTarget.value;
          if (time) save.current(time);
        }}
      />
    );
  },
  () => true,
);

/** A range of days, saved once both ends are picked. */
function RangePicker({
  start,
  end,
  onPicked,
}: {
  start: string | null;
  end: string | null;
  onPicked: (start: string, end: string) => void;
}) {
  const [range, setRange] = useState<DatesRangeValue<string>>([start, end]);
  return (
    <DatePicker
      type="range"
      allowSingleDateInRange
      value={range}
      onChange={(next) => {
        const [first, last] = next as DatesRangeValue<string>;
        setRange([first, last]);
        if (first && last) onPicked(first, last);
      }}
    />
  );
}

/**
 * A relation's rows, each opening its page, and a dropdown to link rows of the other database or unlink them. In
 * reverse, the rows are those of the relation's own database, whose cells it changes.
 */
function RelationCell({
  data,
  row,
  relation,
  reverse,
  editable,
  label,
}: {
  data: DatabaseData;
  row: Row;
  relation: Property;
  reverse: boolean;
  editable: boolean;
  label: string;
}) {
  const store = useStore();
  const pageRoute = usePageRoute();
  const [query, setQuery] = useState("");
  const column: Column = reverse
    ? { key: "", kind: "reverse", relation }
    : { key: relation.id, kind: "property", property: relation };
  const linked = relatedRows(data, valueOf(data, row, column));
  const other = reverse ? relation.database : relation.target;
  const candidates = [...data.related.values()]
    .filter((candidate) => candidate.parent === other)
    .filter((candidate) => pageTitle(candidate).toLowerCase().includes(query.trim().toLowerCase()));
  const toggle = (candidate: Row, linking: boolean) =>
    reverse
      ? setRelated(store, row.space, relation, candidate.id, row.id, linking)
      : setRelated(store, row.space, relation, row.id, candidate.id, linking);

  const shown = (
    <Group gap={6} wrap="wrap">
      {linked.map((target) => (
        <Anchor
          key={target.id}
          size="sm"
          renderRoot={(props) => <Link {...pageRoute(row.space, target.id)} {...props} />}
          onClick={(event) => event.stopPropagation()}
        >
          <Group gap={4} wrap="nowrap">
            <PageIcon icon={target.icon} />
            {pageTitle(target)}
          </Group>
        </Anchor>
      ))}
    </Group>
  );
  if (!other) return <Box py={4}>{shown}</Box>;

  return (
    <DropdownCell label={label} editable={editable} shown={shown}>
      <Stack gap={6}>
        <SearchInput
          size="xs"
          value={query}
          onClear={() => setQuery("")}
          placeholder={t("database.findRow")}
          aria-label={t("database.findRow")}
          onChange={(event) => setQuery(event.currentTarget.value)}
        />
        <ScrollArea.Autosize mah={260}>
          <Stack gap={2}>
            {candidates.length === 0 && (
              <Text size="xs" c="dimmed">
                {t("database.noRows")}
              </Text>
            )}
            {candidates.map((candidate) => {
              const isLinked = linked.some((target) => target.id === candidate.id);
              return (
                <Checkbox
                  key={candidate.id}
                  size="xs"
                  label={pageTitle(candidate)}
                  checked={isLinked}
                  onChange={() => void toggle(candidate, !isLinked)}
                />
              );
            })}
          </Stack>
        </ScrollArea.Autosize>
      </Stack>
    </DropdownCell>
  );
}
