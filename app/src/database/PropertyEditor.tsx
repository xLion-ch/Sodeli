import {
  ActionIcon,
  Button,
  ColorSwatch,
  Divider,
  Group,
  Menu,
  Select,
  Stack,
  Switch,
  Text,
  TextInput,
} from "@mantine/core";
import { IconArrowLeft, IconArrowRight, IconPlus, IconTrash, IconX } from "@tabler/icons-react";
import { useState } from "react";
import { pageTitle } from "../components/pageTitle";
import { t } from "../i18n";
import {
  type DatabaseData,
  moveColumn,
  newOption,
  OPTION_COLORS,
  type Property,
  PROPERTY_NAME_MAX,
  PROPERTY_TYPES,
  type PropertyType,
  updateProperty,
} from "../store/databases";
import { useStore } from "../store/useStore";
import { type Column, columnsOf, movableKeys } from "./columns";
import { typeName } from "./types";

/** A column's settings: its name, its type, a select's options, a relation's database; moving and deleting it. */
export function PropertyEditor({ data, column }: { data: DatabaseData; column: Column }) {
  if (column.kind === "title") return null;
  if (column.kind === "reverse") return <ReverseEditor data={data} relation={column.relation} />;
  return <OwnPropertyEditor data={data} property={column.property} />;
}

function OwnPropertyEditor({ data, property }: { data: DatabaseData; property: Property }) {
  const store = useStore();
  const update = (set: Parameters<typeof updateProperty>[3]) =>
    void updateProperty(store, property.space, property.id, set);
  // Among the columns that move, the rows' titles included.
  const order = movableKeys(columnsOf(data));
  const index = order.indexOf(property.id);
  const move = (by: -1 | 1) => {
    const others = order.filter((key) => key !== property.id);
    const at = index + by;
    void moveColumn(store, property.space, data.database.id, property.id, others[at - 1] ?? null, others[at] ?? null);
  };

  return (
    <Stack gap="xs" w={260}>
      <NameInput
        value={property.name}
        label={t("database.propertyName")}
        onSave={(name) => update({ name })}
        autoFocus={property.name === ""}
      />
      <Select
        size="xs"
        label={t("database.propertyType")}
        data={PROPERTY_TYPES.map((type) => ({ value: type, label: typeName(type) }))}
        value={property.type}
        allowDeselect={false}
        comboboxProps={{ withinPortal: false }}
        onChange={(type) => type && update({ type: type as PropertyType })}
      />
      {(property.type === "select" || property.type === "multiSelect") && <OptionsEditor property={property} />}
      {property.type === "relation" && <RelationEditor data={data} property={property} />}
      {property.type === "date" && <TasksEditor data={data} property={property} />}
      <Divider />
      <Group gap={4} justify="space-between">
        <Group gap={4}>
          <ActionIcon
            variant="default"
            size="sm"
            disabled={index <= 0}
            aria-label={t("database.moveLeft")}
            onClick={() => move(-1)}
          >
            <IconArrowLeft size={14} />
          </ActionIcon>
          <ActionIcon
            variant="default"
            size="sm"
            disabled={index === order.length - 1}
            aria-label={t("database.moveRight")}
            onClick={() => move(1)}
          >
            <IconArrowRight size={14} />
          </ActionIcon>
        </Group>
        <Button
          variant="subtle"
          color="red"
          size="xs"
          leftSection={<IconTrash size={14} />}
          onClick={() => update({ deleted: true })}
        >
          {t("database.deleteProperty")}
        </Button>
      </Group>
    </Stack>
  );
}

/** A name, saved as it's typed. */
function NameInput({
  value,
  label,
  onSave,
  autoFocus,
}: {
  value: string;
  label: string;
  onSave: (name: string) => void;
  autoFocus?: boolean;
}) {
  const [name, setName] = useState(value);
  return (
    <TextInput
      size="xs"
      label={label}
      value={name}
      maxLength={PROPERTY_NAME_MAX}
      autoFocus={autoFocus}
      onChange={(event) => {
        setName(event.currentTarget.value);
        onSave(event.currentTarget.value);
      }}
    />
  );
}

function OptionsEditor({ property }: { property: Property }) {
  const store = useStore();
  const save = (options: Property["options"]) => void updateProperty(store, property.space, property.id, { options });
  return (
    <Stack gap={4}>
      <Text size="xs" fw={500}>
        {t("database.options")}
      </Text>
      {property.options.map((option) => (
        <Group key={option.id} gap={6} wrap="nowrap">
          <Menu position="bottom-start" withinPortal={false}>
            <Menu.Target>
              <ColorSwatch
                component="button"
                type="button"
                size={16}
                color={`var(--mantine-color-${option.color}-filled)`}
                aria-label={t("database.optionColor", { name: option.name })}
                style={{ cursor: "pointer", flex: "none" }}
              />
            </Menu.Target>
            <Menu.Dropdown>
              <Group gap={4} p={4} w={120}>
                {OPTION_COLORS.map((color) => (
                  <ColorSwatch
                    key={color}
                    component="button"
                    type="button"
                    size={18}
                    color={`var(--mantine-color-${color}-filled)`}
                    aria-label={color}
                    onClick={() =>
                      save(property.options.map((other) => (other.id === option.id ? { ...other, color } : other)))
                    }
                    style={{ cursor: "pointer" }}
                  />
                ))}
              </Group>
            </Menu.Dropdown>
          </Menu>
          <OptionName
            name={option.name}
            onSave={(name) =>
              save(property.options.map((other) => (other.id === option.id ? { ...other, name } : other)))
            }
          />
          <ActionIcon
            variant="subtle"
            color="gray"
            size="sm"
            aria-label={t("database.deleteOption", { name: option.name })}
            onClick={() => save(property.options.filter((other) => other.id !== option.id))}
          >
            <IconX size={14} />
          </ActionIcon>
        </Group>
      ))}
      <Button
        variant="subtle"
        size="xs"
        leftSection={<IconPlus size={14} />}
        onClick={() => save([...property.options, newOption("", property.options)])}
        style={{ alignSelf: "flex-start" }}
      >
        {t("database.addOption")}
      </Button>
    </Stack>
  );
}

function OptionName({ name, onSave }: { name: string; onSave: (name: string) => void }) {
  const [value, setValue] = useState(name);
  return (
    <TextInput
      size="xs"
      value={value}
      aria-label={t("database.optionName")}
      autoFocus={name === ""}
      onChange={(event) => setValue(event.currentTarget.value)}
      onBlur={() => value !== name && onSave(value)}
      onKeyDown={(event) => {
        if (event.key === "Enter") event.currentTarget.blur();
      }}
      style={{ flex: 1 }}
    />
  );
}

/**
 * Whether a date's rows are tasks (store/rowTasks.ts): in the list of tasks, done by a checkbox property, and reminding
 * at their start.
 */
function TasksEditor({ data, property }: { data: DatabaseData; property: Property }) {
  const store = useStore();
  const update = (set: Parameters<typeof updateProperty>[3]) =>
    void updateProperty(store, property.space, property.id, set);
  const checkboxes = data.properties.filter((other) => other.type === "checkbox");
  return (
    <Stack gap="xs">
      <Switch
        size="xs"
        label={t("database.asTasks")}
        description={t("database.asTasksHint")}
        checked={property.tasks}
        onChange={(event) => update({ tasks: event.currentTarget.checked })}
      />
      {property.tasks && (
        <>
          <Select
            size="xs"
            label={t("database.doneBy")}
            data={[
              { value: "", label: t("database.doneByNone") },
              ...checkboxes.map((other) => ({ value: other.id, label: other.name || t("database.unnamed") })),
            ]}
            value={checkboxes.some((other) => other.id === property.done) ? property.done : ""}
            allowDeselect={false}
            comboboxProps={{ withinPortal: false }}
            onChange={(done) => update({ done: done || null })}
          />
          <Switch
            size="xs"
            label={t("database.remindAtStart")}
            checked={property.remind}
            onChange={(event) => update({ remind: event.currentTarget.checked })}
          />
        </>
      )}
    </Stack>
  );
}

/** A relation's database, and whether that one shows it in reverse, under which name. */
function RelationEditor({ data, property }: { data: DatabaseData; property: Property }) {
  const store = useStore();
  const update = (set: Parameters<typeof updateProperty>[3]) =>
    void updateProperty(store, property.space, property.id, set);
  const target = data.databases.find((database) => database.id === property.target);
  return (
    <Stack gap="xs">
      <Select
        size="xs"
        label={t("database.relationTarget")}
        placeholder={t("database.relationPick")}
        data={data.databases.map((database) => ({ value: database.id, label: pageTitle(database) }))}
        value={property.target}
        allowDeselect={false}
        searchable
        comboboxProps={{ withinPortal: false }}
        onChange={(target) => target && update({ target })}
      />
      {target && (
        <Switch
          size="xs"
          label={t("database.showReverse", { database: pageTitle(target) })}
          checked={property.reverse !== null}
          onChange={(event) => update({ reverse: event.currentTarget.checked ? pageTitle(data.database) : null })}
        />
      )}
      {target && property.reverse !== null && (
        <NameInput
          value={property.reverse}
          label={t("database.reverseName", { database: pageTitle(target) })}
          onSave={(reverse) => update({ reverse })}
        />
      )}
    </Stack>
  );
}

/** A relation of another database shown here: its name here, or not shown here any more. */
function ReverseEditor({ data, relation }: { data: DatabaseData; relation: Property }) {
  const store = useStore();
  const source = data.databases.find((database) => database.id === relation.database);
  return (
    <Stack gap="xs" w={260}>
      <NameInput
        value={relation.reverse ?? ""}
        label={t("database.propertyName")}
        onSave={(reverse) => void updateProperty(store, relation.space, relation.id, { reverse })}
      />
      <Text size="xs" c="dimmed">
        {t("database.reverseOf", { property: relation.name, database: source ? pageTitle(source) : "" })}
      </Text>
      <Button
        variant="subtle"
        color="gray"
        size="xs"
        onClick={() => void updateProperty(store, relation.space, relation.id, { reverse: null })}
      >
        {t("database.hideReverse")}
      </Button>
    </Stack>
  );
}
