import {
  Anchor,
  Badge,
  Center,
  Checkbox,
  Container,
  Group,
  SegmentedControl,
  Select,
  Stack,
  Text,
  Title,
} from "@mantine/core";
import { IconCalendarDue } from "@tabler/icons-react";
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
  type Task,
  type TaskDue,
  type TaskFilter,
  type TaskSort,
  type TaskStatus,
} from "../store/tasks";
import { useLocalQuery, useStore } from "../store/useStore";
import { SearchInput } from "../components/SearchInput";

const DUE_COLORS = { overdue: "red", today: "orange", later: "gray" } as const;

/**
 * "/tasks": every space's tasks (check list items, and the rows of dates whose rows are tasks) in one list, filtered by status, due date, space and words, and
 * sorted by due date, page or text. A task is checked here as in its page, and its page opens from it.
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
  const now = new Date();
  const shown = tasks ? filterTasks(tasks, filter, dayString(now), now.getTime()) : [];

  return (
    <Container size="md" px={0}>
      <Stack gap="lg">
        <Title order={2}>{t("tasks.title")}</Title>
        <Group gap="sm" align="flex-end" wrap="wrap">
          <SegmentedControl
            aria-label={t("tasks.status")}
            value={filter.status}
            onChange={(status) => set({ status: status as TaskStatus })}
            data={[
              { value: "open", label: t("tasks.open") },
              { value: "done", label: t("tasks.done") },
              { value: "all", label: t("tasks.all") },
            ]}
          />
          <Select
            label={t("tasks.due")}
            value={filter.due}
            onChange={(due) => due && set({ due: due as TaskDue })}
            allowDeselect={false}
            w={170}
            data={[
              { value: "any", label: t("tasks.dueAny") },
              { value: "overdue", label: t("tasks.dueOverdue") },
              { value: "today", label: t("tasks.dueToday") },
              { value: "week", label: t("tasks.dueWeek") },
              { value: "dated", label: t("tasks.dueDated") },
              { value: "none", label: t("tasks.dueNone") },
            ]}
          />
          {spaces && spaces.length > 1 && (
            <Select
              label={t("tasks.space")}
              value={filter.space ?? ""}
              onChange={(space) => set({ space: space || null })}
              allowDeselect={false}
              w={170}
              data={[
                { value: "", label: t("tasks.allSpaces") },
                ...spaces.map((space) => ({ value: space.id, label: spaceLabel(space) })),
              ]}
            />
          )}
          <Select
            label={t("tasks.sort")}
            value={filter.sort}
            onChange={(sort) => sort && set({ sort: sort as TaskSort })}
            allowDeselect={false}
            w={150}
            data={[
              { value: "due", label: t("tasks.sortDue") },
              { value: "page", label: t("tasks.sortPage") },
              { value: "text", label: t("tasks.sortText") },
            ]}
          />
          <SearchInput
            aria-label={t("tasks.filter")}
            placeholder={t("tasks.filter")}
            value={filter.query}
            onClear={() => set({ query: "" })}
            onChange={(event) => set({ query: event.currentTarget.value })}
            style={{ flex: 1, minWidth: 160 }}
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
              />
            ))}
          </Stack>
        )}
      </Stack>
    </Container>
  );
}

function TaskRow({ task, now, onCheck }: { task: Task; now: Date; onCheck: (checked: boolean) => void }) {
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
      {task.due && state && (
        <Badge
          variant="light"
          color={task.checked ? "gray" : DUE_COLORS[state]}
          leftSection={<IconCalendarDue size={12} />}
          tt="none"
          style={{ flexShrink: 0 }}
          data-due-state={state}
        >
          {formatDue(task.due, now, language)}
        </Badge>
      )}
    </Group>
  );
}
