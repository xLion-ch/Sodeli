import { ActionIcon, Box, Button, Group, SimpleGrid, Stack, Text, UnstyledButton } from "@mantine/core";
import { IconChevronLeft, IconChevronRight, IconPlus } from "@tabler/icons-react";
import { useNavigate } from "@tanstack/react-router";
import { usePageRoute } from "../store/viewing";
import { useRef, useState } from "react";
import { ContextMenu } from "../components/ContextMenu";
import { pageTitle } from "../components/pageTitle";
import { language, t } from "../i18n";
import { type CellValue, type DatabaseData, type DateValue, type Row, setCell } from "../store/databases";
import { useStore } from "../store/useStore";
import { type Column, valueOf } from "./columns";
import { RowMenuItems } from "./TableView";
import { dayString, daysBetween, daysOf, instant, monthWeeks, parseDay, shiftDate } from "./dates";

/**
 * Rows on a month's calendar, by a date column, on every day from its start to its end: dragging one to another day
 * moves its date, keeping its times and its length, and a day's "+" makes a row on it.
 */
export function CalendarView({
  data,
  date,
  rows,
  editable,
  newRow,
}: {
  data: DatabaseData;
  /** The date column to place rows by. */
  date: Column | undefined;
  rows: Row[];
  editable: boolean;
  newRow: (cells: Record<string, CellValue>) => Promise<string>;
}) {
  const store = useStore();
  const navigate = useNavigate();
  const pageRoute = usePageRoute();
  const today = dayString(new Date());
  const [month, setMonth] = useState(today.slice(0, 8) + "01");
  const dragged = useRef<string | null>(null);
  const [over, setOver] = useState<string | null>(null);

  if (!date || date.kind !== "property") {
    return (
      <Text size="sm" c="dimmed" py="md">
        {t("database.calendarNeedsDate")}
      </Text>
    );
  }
  const property = date.property;
  const placed = rows.flatMap((row) => {
    const value = valueOf(data, row, date) as DateValue | null;
    return value ? [{ row, value, ...daysOf(value) }] : [];
  });
  placed.sort((a, b) => instant(a.value.start).getTime() - instant(b.value.start).getTime());
  const weeks = monthWeeks(month);
  const first = parseDay(month);
  const shift = (months: number) => setMonth(dayString(new Date(first.getFullYear(), first.getMonth() + months, 1)));
  const weekdays = weeks[0]!.map((day) =>
    new Intl.DateTimeFormat(language, { weekday: "short" }).format(parseDay(day)),
  );

  const drop = async (day: string) => {
    const id = dragged.current;
    dragged.current = null;
    setOver(null);
    const item = placed.find((candidate) => candidate.row.id === id);
    if (!item || item.first === day) return;
    await setCell(store, item.row.space, item.row.id, property.id, shiftDate(item.value, daysBetween(item.first, day)));
  };

  return (
    <Stack gap="xs" data-calendar>
      <Group justify="space-between">
        <Text fw={600} data-month>
          {new Intl.DateTimeFormat(language, { month: "long", year: "numeric" }).format(first)}
        </Text>
        <Group gap={4}>
          <ActionIcon variant="default" aria-label={t("database.previousMonth")} onClick={() => shift(-1)}>
            <IconChevronLeft size={16} />
          </ActionIcon>
          <Button variant="default" size="xs" onClick={() => setMonth(today.slice(0, 8) + "01")}>
            {t("database.today")}
          </Button>
          <ActionIcon variant="default" aria-label={t("database.nextMonth")} onClick={() => shift(1)}>
            <IconChevronRight size={16} />
          </ActionIcon>
        </Group>
      </Group>
      <SimpleGrid
        cols={7}
        spacing={0}
        verticalSpacing={0}
        style={{ border: "1px solid var(--mantine-color-default-border)" }}
      >
        {weekdays.map((name) => (
          <Text key={name} size="xs" c="dimmed" ta="center" py={4}>
            {name}
          </Text>
        ))}
        {weeks.flat().map((day) => {
          const inMonth = day.slice(0, 7) === month.slice(0, 7);
          const items = placed.filter((item) => item.first <= day && day <= item.last);
          return (
            <Box
              key={day}
              mih={96}
              p={4}
              data-day={day}
              style={{
                borderTop: "1px solid var(--mantine-color-default-border)",
                borderLeft: "1px solid var(--mantine-color-default-border)",
                background:
                  over === day
                    ? "var(--mantine-primary-color-light)"
                    : inMonth
                      ? undefined
                      : "var(--mantine-color-default-hover)",
                minWidth: 0,
              }}
              onDragOver={(event) => {
                if (!editable || dragged.current === null) return;
                event.preventDefault();
                setOver(day);
              }}
              onDragLeave={(event) => {
                if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(null);
              }}
              onDrop={(event) => {
                event.preventDefault();
                void drop(day);
              }}
            >
              <Group justify="space-between" gap={2} wrap="nowrap">
                <Text
                  size="xs"
                  fw={day === today ? 700 : undefined}
                  c={day === today ? "var(--mantine-primary-color-filled)" : inMonth ? undefined : "dimmed"}
                >
                  {parseDay(day).getDate()}
                </Text>
                {editable && (
                  <ActionIcon
                    variant="subtle"
                    color="gray"
                    size="xs"
                    aria-label={t("database.newRowOn", { day })}
                    onClick={() => void newRow({ [property.id]: { start: day, end: null } })}
                  >
                    <IconPlus size={12} />
                  </ActionIcon>
                )}
              </Group>
              <Stack gap={2} mt={2}>
                {items.map(({ row }) => (
                  <ContextMenu key={row.id} items={<RowMenuItems row={row} editable={editable} />}>
                    <UnstyledButton
                      draggable={editable}
                      data-event={row.title}
                      onDragStart={(event) => {
                        dragged.current = row.id;
                        event.dataTransfer.effectAllowed = "move";
                        event.dataTransfer.setData("text/plain", pageTitle(row));
                      }}
                      onClick={() => void navigate(pageRoute(row.space, row.id))}
                      px={4}
                      style={{
                        borderRadius: "var(--mantine-radius-sm)",
                        background: "var(--mantine-primary-color-light)",
                        color: "var(--mantine-primary-color-light-color)",
                      }}
                    >
                      <Text size="xs" truncate>
                        {pageTitle(row)}
                      </Text>
                    </UnstyledButton>
                  </ContextMenu>
                ))}
              </Stack>
            </Box>
          );
        })}
      </SimpleGrid>
    </Stack>
  );
}
