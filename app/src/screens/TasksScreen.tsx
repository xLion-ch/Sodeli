import {
  ActionIcon,
  Anchor,
  Badge,
  Button,
  Center,
  Checkbox,
  Container,
  Group,
  Menu,
  Stack,
  Text,
  Title,
} from "@mantine/core";
import { IconCalendarDue, IconCheck, IconChevronDown, IconX } from "@tabler/icons-react";
import { useLocalStorage } from "@mantine/hooks";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { PageIcon } from "../components/PageIcon";
import { pageTitle } from "../components/pageTitle";
import { spaceLabel } from "../components/spaceName";
import { dayString } from "../database/dates";
import { language, t } from "../i18n";
import { dueState, formatDue } from "../store/due";
import { listSpaces } from "../store/spaces";
import {
  DEFAULT_FILTER,
  filterTasks,
  checkTask,
  listTasks,
  readSavedFilter,
  type SavedTaskFilter,
  setTaskDue,
  type Task,
  type TaskFilter,
} from "../store/tasks";
import { useLocalQuery, useStore } from "../store/useStore";
import { SearchInput } from "../components/SearchInput";
import { PopoverSheet } from "../components/PopoverSheet";
import { DueFields } from "../editor/DuePicker";

const DUE_COLORS = { overdue: "red", today: "orange", later: "gray" } as const;

/**
 * "/tasks": every space's tasks (check list items, and the rows of dates whose rows are tasks) in one list, filtered
 * by status, due date, space and words, and sorted by due date, page or text, its filters looking as a database view's
 * quick filters do. A task is checked here as in its page, and its page opens from it.
 */
export function TasksScreen() {
  const store = useStore();
  const tasks = useLocalQuery(listTasks, []);
  const spaces = useLocalQuery(listSpaces, []);
  // The choices stay on the device for the next visit, the words don't.
  const [saved, setSaved] = useLocalStorage<SavedTaskFilter>({
    key: `sodeli.taskFilter.${store.name}`,
    defaultValue: readSavedFilter(null),
    deserialize: (value) => {
      try {
        return readSavedFilter(value === undefined ? null : JSON.parse(value));
      } catch {
        return readSavedFilter(null);
      }
    },
  });
  const [query, setQuery] = useState(DEFAULT_FILTER.query);
  // A space the account left counts as all of them.
  const space =
    saved.space !== null && spaces && !spaces.some((known) => known.id === saved.space) ? null : saved.space;
  const filter: TaskFilter = { ...readSavedFilter(saved), space, query };
  const set = (change: Partial<TaskFilter>) => {
    const { query: words, ...choices } = change;
    if (words !== undefined) setQuery(words);
    if (Object.keys(choices).length > 0) setSaved((current) => ({ ...readSavedFilter(current), ...choices }));
  };
  const changed =
    filter.status !== DEFAULT_FILTER.status ||
    filter.due !== DEFAULT_FILTER.due ||
    filter.space !== DEFAULT_FILTER.space ||
    filter.sort !== DEFAULT_FILTER.sort;
  const now = new Date();
  const shown = tasks ? filterTasks(tasks, filter, dayString(now), now.getTime()) : [];

  return (
    <Container size="md" px={0}>
      <Stack gap="lg">
        <Title order={2}>{t("tasks.title")}</Title>
        <Group justify="space-between" align="flex-start" gap="xs" data-task-filters>
          <Group gap={4} wrap="wrap" role="group" aria-label={t("tasks.filters")}>
            <ChoiceFilter
              label={t("tasks.status")}
              value={filter.status}
              initial={DEFAULT_FILTER.status}
              onChange={(status) => set({ status })}
              choices={[
                { value: "open", label: t("tasks.open") },
                { value: "done", label: t("tasks.done") },
                { value: "all", label: t("tasks.all") },
              ]}
            />
            <ChoiceFilter
              label={t("tasks.due")}
              value={filter.due}
              initial={DEFAULT_FILTER.due}
              onChange={(due) => set({ due })}
              choices={[
                { value: "any", label: t("tasks.dueAny") },
                { value: "overdue", label: t("tasks.dueOverdue") },
                { value: "today", label: t("tasks.dueToday") },
                { value: "week", label: t("tasks.dueWeek") },
                { value: "dated", label: t("tasks.dueDated") },
                { value: "none", label: t("tasks.dueNone") },
              ]}
            />
            {spaces && spaces.length > 1 && (
              <ChoiceFilter
                label={t("tasks.space")}
                value={filter.space ?? ""}
                initial=""
                onChange={(space) => set({ space: space || null })}
                choices={[
                  { value: "", label: t("tasks.allSpaces") },
                  ...spaces.map((space) => ({ value: space.id, label: spaceLabel(space) })),
                ]}
              />
            )}
            <ChoiceFilter
              label={t("tasks.sort")}
              value={filter.sort}
              initial={DEFAULT_FILTER.sort}
              onChange={(sort) => set({ sort })}
              choices={[
                { value: "due", label: t("tasks.sortDue") },
                { value: "page", label: t("tasks.sortPage") },
                { value: "text", label: t("tasks.sortText") },
              ]}
            />
            {changed && (
              <Button variant="subtle" color="gray" size="compact-xs" onClick={() => set(readSavedFilter(null))}>
                {t("quick.reset")}
              </Button>
            )}
          </Group>
          <SearchInput
            size="xs"
            w={200}
            aria-label={t("tasks.filter")}
            placeholder={t("tasks.filter")}
            value={filter.query}
            onClear={() => set({ query: "" })}
            onChange={(event) => set({ query: event.currentTarget.value })}
          />
        </Group>
        {tasks && shown.length === 0 ? (
          <Center py="xl">
            <Text c="dimmed">{tasks.length === 0 ? t("tasks.none") : t("tasks.noneShown")}</Text>
          </Center>
        ) : (
          <Stack gap={4} data-tasks>
            {shown.map((task) => (
              <TaskRow
                key={`${task.space}/${task.id}`}
                task={task}
                now={now}
                onCheck={(checked) => void checkTask(store, task, checked)}
                onDue={(due) => void setTaskDue(store, task, due)}
              />
            ))}
          </Stack>
        )}
      </Stack>
    </Container>
  );
}

/**
 * One of the filter's choices, as a database view's quick filters look: a small button with its name, which opens its
 * choices; once one other than the first is chosen, it shows it, highlighted, with a cross that goes back to the first.
 */
function ChoiceFilter<T extends string>({
  label,
  value,
  initial,
  choices,
  onChange,
}: {
  label: string;
  value: T;
  /** The choice it has unless another is chosen. */
  initial: T;
  choices: { value: T; label: string }[];
  onChange: (value: T) => void;
}) {
  const active = value !== initial;
  const current = choices.find((choice) => choice.value === value) ?? choices[0]!;
  return (
    <Group gap={0} wrap="nowrap">
      <Menu position="bottom-start">
        <Menu.Target>
          <Button
            variant={active ? "light" : "default"}
            color={active ? undefined : "gray"}
            size="compact-xs"
            fw={active ? 500 : 400}
            rightSection={<IconChevronDown size={12} />}
            aria-label={`${label}: ${current.label}`}
            data-task-filter={label}
          >
            {label}: {current.label}
          </Button>
        </Menu.Target>
        <Menu.Dropdown>
          {choices.map((choice) => (
            <Menu.Item
              key={choice.value}
              rightSection={choice.value === value ? <IconCheck size={14} /> : undefined}
              onClick={() => onChange(choice.value)}
            >
              {choice.label}
            </Menu.Item>
          ))}
        </Menu.Dropdown>
      </Menu>
      {active && (
        <ActionIcon
          variant="subtle"
          color="gray"
          size="sm"
          aria-label={t("quick.remove", { name: label })}
          onClick={() => onChange(initial)}
        >
          <IconX size={12} />
        </ActionIcon>
      )}
    </Group>
  );
}

function TaskRow({
  task,
  now,
  onCheck,
  onDue,
}: {
  task: Task;
  now: Date;
  onCheck: (checked: boolean) => void;
  /** Changes its due date, or removes it. */
  onDue: (due: string | null) => void;
}) {
  const state = task.due ? dueState(task.due, now) : null;
  return (
    <Group gap="sm" wrap="nowrap" align="flex-start" py={6} data-task={task.id}>
      <Checkbox
        mt={2}
        checked={task.checked}
        disabled={!task.editable}
        onChange={(event) => onCheck(event.currentTarget.checked)}
        aria-label={task.text || t("tasks.untitled")}
      />
      <Stack gap={2} style={{ flex: 1, minWidth: 0 }}>
        <Text
          size="sm"
          td={task.checked ? "line-through" : undefined}
          c={task.checked ? "dimmed" : task.text === "" ? "dimmed" : undefined}
        >
          {task.row ? (
            <Anchor
              inherit
              c="inherit"
              renderRoot={(props) => (
                <Link
                  to="/spaces/$space/pages/$page"
                  params={{ space: task.space, page: task.row!.page.id }}
                  {...props}
                />
              )}
            >
              {task.text || t("tasks.untitled")}
            </Anchor>
          ) : (
            task.text || t("tasks.untitled")
          )}
        </Text>
        <Group gap="xs" wrap="nowrap">
          <Anchor
            size="xs"
            c="dimmed"
            renderRoot={(props) => (
              <Link to="/spaces/$space/pages/$page" params={{ space: task.space, page: task.page.id }} {...props} />
            )}
          >
            <Group gap={4} wrap="nowrap">
              <PageIcon icon={task.page.icon} size={12} database={task.page.kind === "database"} />
              {pageTitle(task.page)}
            </Group>
          </Anchor>
        </Group>
      </Stack>
      {task.due && state && <DueBadge task={task} due={task.due} state={state} now={now} onDue={onDue} />}
    </Group>
  );
}

/** A task's due date, which a click changes or removes where the account may write. */
function DueBadge({
  task,
  due,
  state,
  now,
  onDue,
}: {
  task: Task;
  due: string;
  state: keyof typeof DUE_COLORS;
  now: Date;
  onDue: (due: string | null) => void;
}) {
  const [opened, setOpened] = useState(false);
  const badge = (
    <Badge
      variant="light"
      color={task.checked ? "gray" : DUE_COLORS[state]}
      leftSection={<IconCalendarDue size={12} />}
      tt="none"
      style={{ flexShrink: 0, cursor: task.writable ? "pointer" : undefined }}
      data-due-state={state}
      {...(task.writable && {
        component: "button" as const,
        "aria-label": `${t("due.change")}: ${formatDue(due, now, language)}`,
        onClick: () => setOpened((open) => !open),
      })}
    >
      {formatDue(due, now, language)}
    </Badge>
  );
  if (!task.writable) return badge;
  return (
    <PopoverSheet
      target={badge}
      title={t("due.change")}
      opened={opened}
      onChange={setOpened}
      position="bottom-end"
      shadow="md"
      trapFocus
    >
      {opened && <DueFields date={due} onSet={onDue} onClose={() => setOpened(false)} />}
    </PopoverSheet>
  );
}
