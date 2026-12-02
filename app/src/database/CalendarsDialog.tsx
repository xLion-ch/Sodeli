import {
  Accordion,
  ActionIcon,
  Badge,
  Button,
  ColorSwatch,
  CopyButton,
  Group,
  Menu,
  Modal,
  MultiSelect,
  NumberInput,
  Select,
  Stack,
  Switch,
  Text,
  TextInput,
  Tooltip,
} from "@mantine/core";
import { IconCheck, IconCopy, IconPlus, IconTrash, IconX } from "@tabler/icons-react";
import { useState } from "react";
import { useServerAddress } from "../components/useServerAddress";
import { language, t } from "../i18n";
import {
  calendarAddress,
  type Calendar,
  createCalendar,
  listCalendars,
  TITLE_TEXT_MAX,
  updateCalendar,
} from "../store/calendars";
import { type CellValue, type DatabaseData, OPTION_COLORS, type PropertyType } from "../store/databases";
import { useLocalQuery, useStore, useSyncer } from "../store/useStore";
import { api } from "../api/client";
import { canSealAgain, isPageSealed, makePagePlain, sealPageAgain } from "../components/encryption/plain";
import { PlainConfirm, SealAgainOffer } from "../components/encryption/PlainConfirm";
import { FREE_TEXT_TYPES, renderTitle, TITLE_KEY, type TitlePart, TOKEN_TYPES } from "./calendarTitle";
import { type Column, columnName, columnType } from "./columns";
import { applyView } from "./query";
import { FilterEditor } from "./ViewToolbar";

/** The types a calendar gives events made in calendar apps values of. */
const VALUE_TYPES: PropertyType[] = ["text", "url", "number", "select", "multiSelect", "checkbox"];

function nameOf(column: Column): string {
  return columnName(column, t("database.titleColumn")) || t("database.unnamed");
}

/**
 * A database's calendars, which calendar apps show by CalDAV: each the rows with a date that pass its filter, titled
 * by a template, with values for the events made there, a colour and its address. The same for every member; readers
 * see them, owners and editors change them. A database of an encrypted space is rewritten in plaintext first, as
 * calendar apps need, once that's confirmed; its last calendar gone, it may be encrypted again.
 */
export function CalendarsDialog({
  opened,
  onClose,
  data,
  columns,
  editable,
}: {
  opened: boolean;
  onClose: () => void;
  data: DatabaseData;
  columns: Column[];
  editable: boolean;
}) {
  const store = useStore();
  const { space, id: database } = data.database;
  const calendars = useLocalQuery((store) => listCalendars(store, space, database), [space, database]);
  const [open, setOpen] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [sealable, setSealable] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const syncer = useSyncer();
  const dates = columns.filter((column) => columnType(column) === "date");

  const add = async (plainNow = false) => {
    if (!plainNow && (await isPageSealed(store, space, database))) return setConfirming(true);
    setSealable(false);
    try {
      if (plainNow) await makePagePlain(store, syncer, space, database);
    } catch {
      return setError(t("encryption.keyNeeded"));
    }
    setConfirming(false);
    setError(null);
    const name = data.database.title.trim() || t("calendars.untitled");
    setOpen(await createCalendar(store, space, database, name, dates[0]?.key ?? null));
  };

  const deleted = async () => {
    const links = await api.links(space, database).catch(() => null);
    const left = (await listCalendars(store, space, database)).length;
    setSealable(links !== null && (await canSealAgain(store, space, database, left > 0 || links.links.length > 0)));
  };

  return (
    <Modal opened={opened} onClose={onClose} title={t("calendars.title")} size="lg">
      <Stack gap="md" data-calendars>
        <Text size="sm" c="dimmed">
          {t("calendars.text")}
        </Text>
        {dates.length === 0 && <Text size="sm">{t("calendars.noDate")}</Text>}
        {calendars && calendars.length === 0 && dates.length > 0 && (
          <Text size="sm" c="dimmed">
            {t("calendars.none")}
          </Text>
        )}
        {calendars && calendars.length > 0 && (
          <Accordion variant="contained" value={open} onChange={setOpen}>
            {calendars.map((calendar) => (
              <Accordion.Item key={calendar.id} value={calendar.id} data-calendar={calendar.name}>
                <Accordion.Control
                  icon={<ColorSwatch size={14} color={`var(--mantine-color-${calendar.color}-filled)`} />}
                >
                  {calendar.name || t("calendars.untitled")}
                </Accordion.Control>
                <Accordion.Panel>
                  <CalendarEditor
                    calendar={calendar}
                    data={data}
                    columns={columns}
                    editable={editable}
                    onDeleted={() => void deleted()}
                  />
                </Accordion.Panel>
              </Accordion.Item>
            ))}
          </Accordion>
        )}
        {confirming && (
          <PlainConfirm
            text={t("encryption.shareCalendarText")}
            onConfirm={() => add(true)}
            onCancel={() => setConfirming(false)}
          />
        )}
        {sealable && (
          <SealAgainOffer
            text={t("encryption.sealCalendarText")}
            onSeal={() => sealPageAgain(store, syncer, space, database)}
          />
        )}
        {error && (
          <Text size="sm" c="red">
            {error}
          </Text>
        )}
        {editable && dates.length > 0 && (
          <Group>
            <Button leftSection={<IconPlus size={16} />} onClick={() => void add()}>
              {t("calendars.add")}
            </Button>
          </Group>
        )}
      </Stack>
    </Modal>
  );
}

function CalendarEditor({
  calendar,
  data,
  columns,
  editable,
  onDeleted,
}: {
  calendar: Calendar;
  data: DatabaseData;
  columns: Column[];
  editable: boolean;
  onDeleted: () => void;
}) {
  const store = useStore();
  const server = useServerAddress();
  const save = (set: Parameters<typeof updateCalendar>[3]) =>
    void updateCalendar(store, calendar.space, calendar.id, set);
  const dates = columns.filter((column) => columnType(column) === "date");
  const date = dates.find((column) => column.key === calendar.date) ?? dates[0];
  const address = server ? calendarAddress(server, calendar) : "";

  return (
    <Stack gap="md">
      <Group gap="sm" align="flex-end" wrap="nowrap">
        <NameInput name={calendar.name} editable={editable} onSave={(name) => save({ name })} />
        <Group gap={4} pb={8} wrap="nowrap" aria-label={t("calendars.color")} role="radiogroup">
          {OPTION_COLORS.map((color) => (
            <ColorSwatch
              key={color}
              component="button"
              type="button"
              size={18}
              color={`var(--mantine-color-${color}-filled)`}
              aria-label={color}
              aria-checked={calendar.color === color}
              role="radio"
              disabled={!editable}
              onClick={() => save({ color })}
              style={{ cursor: editable ? "pointer" : undefined, color: "white" }}
            >
              {calendar.color === color && <IconCheck size={12} />}
            </ColorSwatch>
          ))}
        </Group>
      </Group>
      <Select
        label={t("calendars.date")}
        data={dates.map((column) => ({ value: column.key, label: nameOf(column) }))}
        value={date?.key ?? null}
        allowDeselect={false}
        disabled={!editable}
        onChange={(key) => key && save({ date: key })}
      />
      <Stack gap={4}>
        <Text size="sm" fw={500}>
          {t("calendars.filter")}
        </Text>
        <FilterEditor
          data={data}
          filters={calendar.filters}
          columns={columns}
          editable={editable}
          relative={false}
          onChange={({ filters }) => filters && save({ filters })}
        />
      </Stack>
      <TitleEditor calendar={calendar} data={data} columns={columns} editable={editable} onSave={save} />
      <ValuesEditor calendar={calendar} columns={columns} editable={editable} onSave={save} />
      <TextInput
        label={t("calendars.address")}
        readOnly
        value={address}
        onFocus={(event) => event.currentTarget.select()}
        rightSectionPointerEvents="all"
        rightSection={
          <CopyButton value={address}>
            {({ copied, copy }) => (
              <Tooltip label={copied ? t("common.copied") : t("common.copy")} withArrow>
                <ActionIcon
                  variant="subtle"
                  color={copied ? "teal" : "gray"}
                  aria-label={t("common.copy")}
                  onClick={copy}
                >
                  {copied ? <IconCheck size={16} /> : <IconCopy size={16} />}
                </ActionIcon>
              </Tooltip>
            )}
          </CopyButton>
        }
      />
      {editable && (
        <Group justify="flex-end">
          <Button
            variant="subtle"
            color="red"
            leftSection={<IconTrash size={16} />}
            onClick={() => void updateCalendar(store, calendar.space, calendar.id, { deleted: true }).then(onDeleted)}
          >
            {t("calendars.delete")}
          </Button>
        </Group>
      )}
    </Stack>
  );
}

/** The calendar's name, saved as the field is left or Enter is pressed. */
function NameInput({ name, editable, onSave }: { name: string; editable: boolean; onSave: (name: string) => void }) {
  const [value, setValue] = useState(name);
  const [editing, setEditing] = useState(false);
  const commit = () => {
    setEditing(false);
    if (value.trim() !== name) onSave(value.trim());
  };
  return (
    <TextInput
      label={t("calendars.name")}
      style={{ flex: 1 }}
      value={editing ? value : name}
      disabled={!editable}
      maxLength={200}
      onFocus={() => {
        setValue(name);
        setEditing(true);
      }}
      onChange={(event) => setValue(event.currentTarget.value)}
      onBlur={commit}
      onKeyDown={(event) => event.key === "Enter" && event.currentTarget.blur()}
    />
  );
}

/**
 * The events' titles: text and property tokens, in order, with the title of the calendar's first event as a preview.
 * Tokens are the rows' names, texts and links (one of them, which takes the rest when read back), selects and
 * checkboxes.
 */
function TitleEditor({
  calendar,
  data,
  columns,
  editable,
  onSave,
}: {
  calendar: Calendar;
  data: DatabaseData;
  columns: Column[];
  editable: boolean;
  onSave: (set: { title: TitlePart[] }) => void;
}) {
  const parts: TitlePart[] = calendar.title.length > 0 ? calendar.title : [{ column: TITLE_KEY }];
  const byKey = new Map(columns.map((column) => [column.key, column]));
  const isFreeText = (key: string) => {
    const column = byKey.get(key);
    return (
      column?.kind === "title" || (FREE_TEXT_TYPES as readonly string[]).includes(column ? columnType(column) : "")
    );
  };
  const hasFreeText = parts.some((part) => typeof part !== "string" && isFreeText(part.column));
  const offered = columns.filter(
    (column) =>
      column.kind !== "reverse" &&
      (column.kind === "title" || (TOKEN_TYPES as readonly string[]).includes(columnType(column))) &&
      !(hasFreeText && isFreeText(column.key)),
  );
  const properties = data.properties.map(({ id, type, options }) => ({ id, type, options }));
  const date = calendar.date ?? data.properties.find((property) => property.type === "date")?.id;
  const shown = applyView(data, { filters: calendar.filters, sorts: [] }, columns, language);
  const example = shown.find((row) => date !== undefined && row.cells[date] != null) ?? shown[0];
  const set = (index: number, part: TitlePart | null) =>
    onSave({
      title:
        part === null ? parts.filter((_, at) => at !== index) : parts.map((other, at) => (at === index ? part : other)),
    });

  return (
    <Stack gap={4}>
      <Text size="sm" fw={500}>
        {t("calendars.titleLabel")}
      </Text>
      <Group gap={4} data-title-template>
        {parts.map((part, index) =>
          typeof part === "string" ? (
            <TextInput
              key={index}
              size="xs"
              w={Math.max(48, part.length * 8 + 24)}
              value={part}
              maxLength={TITLE_TEXT_MAX}
              disabled={!editable}
              aria-label={t("calendars.textPart")}
              onChange={(event) => set(index, event.currentTarget.value)}
              rightSection={
                editable && (
                  <ActionIcon
                    size="xs"
                    variant="subtle"
                    color="gray"
                    aria-label={t("calendars.removePart")}
                    onClick={() => set(index, null)}
                  >
                    <IconX size={10} />
                  </ActionIcon>
                )
              }
            />
          ) : (
            <Badge
              key={index}
              variant="light"
              size="lg"
              tt="none"
              rightSection={
                editable && (
                  <ActionIcon
                    size="xs"
                    variant="transparent"
                    aria-label={t("calendars.removePart")}
                    onClick={() => set(index, null)}
                  >
                    <IconX size={10} />
                  </ActionIcon>
                )
              }
            >
              {byKey.get(part.column) ? nameOf(byKey.get(part.column)!) : t("database.unnamed")}
            </Badge>
          ),
        )}
        {editable && (
          <Menu position="bottom-start">
            <Menu.Target>
              <Button variant="subtle" size="xs" leftSection={<IconPlus size={14} />}>
                {t("calendars.addToken")}
              </Button>
            </Menu.Target>
            <Menu.Dropdown>
              {offered.map((column) => (
                <Menu.Item key={column.key} onClick={() => onSave({ title: [...parts, " ", { column: column.key }] })}>
                  {nameOf(column)}
                </Menu.Item>
              ))}
            </Menu.Dropdown>
          </Menu>
        )}
        {editable && (
          <Button
            variant="subtle"
            size="xs"
            leftSection={<IconPlus size={14} />}
            onClick={() => onSave({ title: [...parts, " "] })}
          >
            {t("calendars.addText")}
          </Button>
        )}
      </Group>
      <Text size="xs" c="dimmed" data-title-preview>
        {example
          ? t("calendars.preview", { title: renderTitle(parts, example.title, example.cells, properties) })
          : t("calendars.previewNone")}
      </Text>
    </Stack>
  );
}

/** The values events made in calendar apps start with, by property, over those the filter asks for. */
function ValuesEditor({
  calendar,
  columns,
  editable,
  onSave,
}: {
  calendar: Calendar;
  columns: Column[];
  editable: boolean;
  onSave: (set: { values: Record<string, CellValue> }) => void;
}) {
  const candidates = columns.filter(
    (column): column is Extract<Column, { kind: "property" }> =>
      column.kind === "property" && VALUE_TYPES.includes(column.property.type),
  );
  const entries = Object.entries(calendar.values).flatMap(([key, value]) => {
    const column = candidates.find((candidate) => candidate.key === key);
    return column ? [{ column, value }] : [];
  });
  const unused = candidates.find((column) => !(column.key in calendar.values));
  const set = (key: string, value: CellValue | undefined) => {
    const values = { ...calendar.values };
    if (value === undefined) delete values[key];
    else values[key] = value;
    onSave({ values });
  };

  return (
    <Stack gap={4} data-calendar-values>
      <Text size="sm" fw={500}>
        {t("calendars.values")}
      </Text>
      <Text size="xs" c="dimmed">
        {t("calendars.valuesText")}
      </Text>
      {entries.map(({ column, value }) => (
        <Group key={column.key} gap={4} wrap="nowrap">
          <Select
            size="xs"
            w={160}
            aria-label={t("database.filterColumn")}
            data={candidates
              .filter((candidate) => candidate.key === column.key || !(candidate.key in calendar.values))
              .map((candidate) => ({ value: candidate.key, label: nameOf(candidate) }))}
            value={column.key}
            allowDeselect={false}
            disabled={!editable}
            onChange={(key) => {
              if (!key || key === column.key) return;
              const values = { ...calendar.values };
              delete values[column.key];
              onSave({
                values: { ...values, [key]: emptyValue(candidates.find((one) => one.key === key)!.property.type) },
              });
            }}
          />
          <ValueInput column={column} value={value} editable={editable} onChange={(next) => set(column.key, next)} />
          {editable && (
            <ActionIcon
              variant="subtle"
              color="gray"
              aria-label={t("calendars.removePart")}
              onClick={() => set(column.key, undefined)}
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
          onClick={() => set(unused.key, emptyValue(unused.property.type))}
        >
          {t("calendars.addValue")}
        </Button>
      )}
    </Stack>
  );
}

function emptyValue(type: PropertyType): CellValue {
  if (type === "checkbox") return true;
  if (type === "multiSelect") return [];
  return null;
}

function ValueInput({
  column,
  value,
  editable,
  onChange,
}: {
  column: Extract<Column, { kind: "property" }>;
  value: CellValue;
  editable: boolean;
  onChange: (value: CellValue) => void;
}) {
  const common = {
    size: "xs" as const,
    style: { flex: 1 },
    "aria-label": t("database.filterValue"),
    disabled: !editable,
  };
  const options = column.property.options.map((option) => ({
    value: option.id,
    label: option.name || t("database.unnamed"),
  }));
  switch (column.property.type) {
    case "number":
      return (
        <NumberInput
          {...common}
          value={typeof value === "number" ? value : ""}
          onChange={(next) => onChange(typeof next === "number" ? next : null)}
        />
      );
    case "select":
      return <Select {...common} data={options} value={typeof value === "string" ? value : null} onChange={onChange} />;
    case "multiSelect":
      return (
        <MultiSelect
          {...common}
          data={options}
          value={Array.isArray(value) ? value.filter((id) => typeof id === "string") : []}
          onChange={onChange}
        />
      );
    case "checkbox":
      return (
        <Switch
          {...common}
          checked={value === true}
          label={value === true ? t("database.op.checked") : t("database.op.unchecked")}
          onChange={(event) => onChange(event.currentTarget.checked)}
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
