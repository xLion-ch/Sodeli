import { ActionIcon, Box, Text, UnstyledButton, useMantineTheme } from "@mantine/core";
import { useMediaQuery } from "@mantine/hooks";
import { IconPlus } from "@tabler/icons-react";
import { useNavigate } from "@tanstack/react-router";
import { type PointerEvent, type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import { ContextMenu } from "../components/ContextMenu";
import { pageTitle } from "../components/pageTitle";
import { language, t } from "../i18n";
import { type CellValue, type DateValue, type Row, setCell } from "../store/databases";
import { usePageRoute } from "../store/viewing";
import { useStore } from "../store/useStore";
import { RowMenuItems } from "./TableView";
import { dayString, daysBetween, parseDay, shiftDate } from "./dates";
import { at, clock, DAY_MINUTES, layoutBars, layoutDay, moveTo, SHORTEST, snap, SNAP, timedOf } from "./week";

/** A row on the calendar, with its date and the days it spans. */
export interface Placed {
  row: Row;
  value: DateValue;
  first: string;
  last: string;
}

/** An hour's height, in pixels. */
const HOUR = 48;
/** The hours' column, in pixels. */
const GUTTER = 52;
/** A bar's height above the grid, in pixels. */
const BAR = 22;
/** How far a mouse goes before a press is a drag, in pixels. */
const SLOP = 4;
/** The hour the grid opens at. */
const OPENS_AT = 8;

const BORDER = "1px solid var(--mantine-color-default-border)";

/** What the pointer is doing on the grid: making a row over a time, or moving one or its end. */
type Gesture =
  | { kind: "create"; day: string; from: number; to: number; x: number; y: number; moved: boolean; touch: boolean }
  | { kind: "move"; item: Placed; day: string; start: number; grab: number; x: number; y: number; moved: boolean }
  | { kind: "resize"; item: Placed; day: string; start: number; end: number; moved: boolean };

/**
 * A week as an hour grid, Monday first: rows with a time on one day as blocks at their times, side by side where they
 * overlap; days, and times over more than a day, as bars above it; a line at the time it is. With a mouse or a pen, a
 * block is dragged to another time or day, its lower edge to another end, and a drag over free time makes a row there;
 * a click or a tap on free time makes one at that half hour, and a bar is dragged to another day. On a phone, three
 * days show, and the grid scrolls sideways for the others.
 */
export function WeekView({
  days,
  placed,
  property,
  editable,
  newRow,
}: {
  /** The week's seven days ("YYYY-MM-DD"). */
  days: string[];
  placed: Placed[];
  /** The date property rows are placed by. */
  property: string;
  editable: boolean;
  newRow: (cells: Record<string, CellValue>) => Promise<string>;
}) {
  const store = useStore();
  const navigate = useNavigate();
  const pageRoute = usePageRoute();
  const theme = useMantineTheme();
  const narrow = useMediaQuery(`(max-width: ${theme.breakpoints.sm})`) ?? false;
  const scroller = useRef<HTMLDivElement>(null);
  const columns = useRef<(HTMLDivElement | null)[]>([]);
  const [gesture, setGesture] = useState<Gesture | null>(null);
  // A click right after a drag ends where it started: not one that opens the row.
  const dragged = useRef(false);
  const [now, setNow] = useState(() => new Date());
  const today = dayString(now);

  // The time it is, each minute.
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  // Each week opens at the morning, and on a phone at today, if it's in it.
  const week = days[0];
  useLayoutEffect(() => {
    const element = scroller.current;
    if (!element) return;
    element.scrollTop = OPENS_AT * HOUR - 8;
    const index = days.indexOf(dayString(new Date()));
    element.scrollLeft = narrow && index > 0 ? (Math.min(index, 4) * (element.clientWidth - GUTTER)) / 3 : 0;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once a week, not at each render
  }, [week, narrow]);

  // Escape lets go of what's dragged, changing nothing.
  useEffect(() => {
    if (!gesture) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setGesture(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [gesture]);

  const timed = placed.flatMap((item) => {
    const time = timedOf(item.value);
    return time && days.includes(time.day) ? [{ item, ...time }] : [];
  });
  const bars = layoutBars(
    placed.filter((item) => !timedOf(item.value)).map((item) => ({ id: item.row.id, value: item.value })),
    days,
  );
  const lanes = Math.max(1, ...bars.map((bar) => bar.lane + 1));

  /** The day and the minute under the pointer, the day the nearest column's. */
  const pointAt = (event: { clientX: number; clientY: number }) => {
    let index = 0;
    columns.current.forEach((column, candidate) => {
      if (column && event.clientX >= column.getBoundingClientRect().left) index = candidate;
    });
    const rect = columns.current[index]!.getBoundingClientRect();
    const minute = ((event.clientY - rect.top) / HOUR) * 60;
    return { day: days[index]!, minute: Math.min(DAY_MINUTES, Math.max(0, minute)) };
  };

  const far = (event: PointerEvent, from: { x: number; y: number }) =>
    Math.abs(event.clientX - from.x) > SLOP || Math.abs(event.clientY - from.y) > SLOP;

  const onPointerMove = (event: PointerEvent) => {
    if (!gesture) return;
    const point = pointAt(event);
    if (gesture.kind === "create") {
      if (gesture.touch) return;
      const moved = gesture.moved || far(event, gesture);
      setGesture({ ...gesture, moved, to: Math.min(DAY_MINUTES, Math.max(0, snap(point.minute))) });
    } else if (gesture.kind === "move") {
      const moved = gesture.moved || far(event, gesture);
      const time = timedOf(gesture.item.value)!;
      const length = time.end - time.start;
      const start = Math.min(DAY_MINUTES - Math.max(length, SNAP), Math.max(0, snap(point.minute - gesture.grab)));
      setGesture({ ...gesture, moved, day: point.day, start });
    } else {
      const end = Math.max(gesture.start + SNAP, snap(Math.min(DAY_MINUTES, point.minute)));
      setGesture({ ...gesture, moved: true, end });
    }
  };

  const onPointerUp = (event: PointerEvent) => {
    if (!gesture) return;
    setGesture(null);
    if (gesture.kind === "create") {
      if (gesture.touch && far(event, gesture)) return;
      if (gesture.moved && gesture.to !== gesture.from) {
        const from = Math.min(gesture.from, gesture.to);
        const to = Math.max(gesture.from, gesture.to);
        void newRow({ [property]: { start: at(gesture.day, from), end: at(gesture.day, to) } });
      } else {
        const start = Math.min(DAY_MINUTES - 30, Math.floor(pointAt(event).minute / 30) * 30);
        void newRow({ [property]: { start: at(gesture.day, start), end: null } });
      }
      return;
    }
    if (!gesture.moved) return;
    dragged.current = true;
    const { row, value } = gesture.item;
    const changed =
      gesture.kind === "move"
        ? moveTo(value, gesture.day, gesture.start)
        : { start: value.start, end: at(gesture.day, gesture.end) };
    if (changed.start !== value.start || changed.end !== value.end) {
      void setCell(store, row.space, row.id, property, changed);
    }
  };

  const capture = (event: PointerEvent) => {
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  /** Whether a press starts a drag: the main button of a mouse or a pen, in a calendar that can be changed. */
  const drags = (event: PointerEvent) => editable && event.button === 0 && event.pointerType !== "touch";

  // On the columns, where the presses on blocks, captured, bubble to as well.
  const pointer = { onPointerMove, onPointerUp, onPointerCancel: () => setGesture(null) };

  // Each day's blocks, with the one being dragged where it's dragged to.
  const blocks = days.map((day) => {
    const shown = timed.flatMap(({ item, start, end }) => {
      if (gesture && gesture.kind !== "create" && gesture.moved && gesture.item.row.id === item.row.id) {
        if (gesture.kind === "resize") return day === gesture.day ? [{ item, start, end: gesture.end }] : [];
        return day === gesture.day ? [{ item, start: gesture.start, end: gesture.start + (end - start) }] : [];
      }
      return timedOf(item.value)!.day === day ? [{ item, start, end }] : [];
    });
    const layout = layoutDay(shown.map(({ item, start, end }) => ({ id: item.row.id, start, end })));
    return shown.map((block) => ({ ...block, ...layout.get(block.item.row.id)! }));
  });

  const width = narrow ? `calc(${GUTTER}px + (100% - ${GUTTER}px) * 7 / 3)` : "100%";
  const grid = { display: "grid", gridTemplateColumns: `${GUTTER}px repeat(7, minmax(0, 1fr))`, width };
  const corner = {
    position: "sticky" as const,
    left: 0,
    zIndex: 2,
    background: "var(--mantine-color-body)",
  };

  return (
    <Box
      ref={scroller}
      data-week
      style={{
        border: BORDER,
        overflow: "auto",
        maxHeight: "min(70vh, 720px)",
        position: "relative",
        scrollSnapType: narrow ? "x mandatory" : undefined,
        scrollPaddingLeft: GUTTER,
        overscrollBehaviorX: "contain",
        // Dragging selects no text.
        userSelect: "none",
        WebkitUserSelect: "none",
      }}
    >
      <Box
        style={{
          ...grid,
          position: "sticky",
          top: 0,
          zIndex: 3,
          background: "var(--mantine-color-body)",
          borderBottom: BORDER,
        }}
      >
        <Box style={corner} />
        {days.map((day) => (
          <DayHead
            key={day}
            day={day}
            today={day === today}
            add={editable ? () => void newRow({ [property]: { start: day, end: null } }) : undefined}
          />
        ))}
        <Box style={{ ...corner, display: "flex", alignItems: "flex-end", justifyContent: "flex-end" }} pr={6} pb={4}>
          <Text size="xs" c="dimmed" lh={1}>
            {t("database.allDay")}
          </Text>
        </Box>
        <AllDay
          days={days}
          lanes={lanes}
          editable={editable}
          drop={(id, day) => {
            const item = placed.find((candidate) => candidate.row.id === id);
            if (!item || item.first === day) return;
            void setCell(
              store,
              item.row.space,
              item.row.id,
              property,
              shiftDate(item.value, daysBetween(item.first, day)),
            );
          }}
        >
          {bars.map((bar) => {
            const item = placed.find((candidate) => candidate.row.id === bar.id)!;
            return (
              <ContextMenu key={bar.id} items={<RowMenuItems row={item.row} editable={editable} />}>
                <UnstyledButton
                  draggable={editable}
                  data-event={item.row.title}
                  onDragStart={(event) => {
                    event.dataTransfer.effectAllowed = "move";
                    event.dataTransfer.setData("application/x-sodeli-row", item.row.id);
                    event.dataTransfer.setData("text/plain", pageTitle(item.row));
                  }}
                  onClick={() => void navigate(pageRoute(item.row.space, item.row.id))}
                  px={6}
                  style={{
                    gridColumn: `${bar.from + 1} / ${bar.to + 2}`,
                    gridRow: bar.lane + 1,
                    zIndex: 1,
                    minWidth: 0,
                    margin: `0 ${bar.after ? 0 : 3}px 0 ${bar.before ? 0 : 3}px`,
                    borderRadius: `${bar.before ? 0 : 4}px ${bar.after ? 0 : 4}px ${bar.after ? 0 : 4}px ${bar.before ? 0 : 4}px`,
                    background: "var(--mantine-primary-color-filled)",
                    color: "var(--mantine-primary-color-contrast)",
                  }}
                >
                  <Text size="xs" truncate lh={`${BAR - 2}px`}>
                    {pageTitle(item.row)}
                  </Text>
                </UnstyledButton>
              </ContextMenu>
            );
          })}
        </AllDay>
      </Box>
      <Box style={grid}>
        <Box style={{ ...corner, zIndex: 2, height: 24 * HOUR, position: "sticky" }}>
          {Array.from({ length: 23 }, (_, index) => (
            <Text
              key={index}
              size="xs"
              c="dimmed"
              ta="right"
              pr={6}
              lh={1}
              style={{ position: "absolute", top: (index + 1) * HOUR - 6, right: 0 }}
            >
              {clock((index + 1) * 60)}
            </Text>
          ))}
        </Box>
        {days.map((day, index) => (
          <Box
            key={day}
            ref={(element: HTMLDivElement | null) => {
              columns.current[index] = element;
            }}
            data-day={day}
            {...pointer}
            onPointerDown={(event) => {
              if (!editable || event.button !== 0 || event.target !== event.currentTarget) return;
              const touch = event.pointerType === "touch";
              if (!touch) event.currentTarget.setPointerCapture(event.pointerId);
              const from = snap(pointAt(event).minute);
              setGesture({
                kind: "create",
                day,
                from,
                to: from,
                x: event.clientX,
                y: event.clientY,
                moved: false,
                touch,
              });
            }}
            style={{
              position: "relative",
              height: 24 * HOUR,
              borderLeft: BORDER,
              minWidth: 0,
              scrollSnapAlign: "start",
              cursor: editable ? "cell" : undefined,
              backgroundImage: `repeating-linear-gradient(to bottom, transparent 0 ${HOUR - 1}px, var(--mantine-color-default-border) ${HOUR - 1}px ${HOUR}px)`,
            }}
          >
            {gesture?.kind === "create" && gesture.moved && gesture.day === day && (
              <Box
                style={{
                  position: "absolute",
                  left: 2,
                  right: 2,
                  top: (Math.min(gesture.from, gesture.to) / 60) * HOUR,
                  height: (Math.max(SNAP, Math.abs(gesture.to - gesture.from)) / 60) * HOUR,
                  borderRadius: 4,
                  background: "var(--mantine-primary-color-light)",
                  border: "1px dashed var(--mantine-primary-color-filled)",
                  pointerEvents: "none",
                }}
              >
                <Text size="xs" px={4} c="var(--mantine-primary-color-light-color)">
                  {clock(Math.min(gesture.from, gesture.to))} – {clock(Math.max(gesture.from, gesture.to))}
                </Text>
              </Box>
            )}
            {blocks[index]!.map(({ item, start, end, column, columns: count }) => {
              const active = gesture !== null && gesture.kind !== "create" && gesture.item.row.id === item.row.id;
              const height = (Math.max(end - start, SHORTEST) / 60) * HOUR - 2;
              const tall = height >= 34;
              return (
                <ContextMenu key={item.row.id} items={<RowMenuItems row={item.row} editable={editable} />}>
                  <UnstyledButton
                    data-event={item.row.title}
                    onPointerDown={(event) => {
                      if (!drags(event)) return;
                      capture(event);
                      const time = timedOf(item.value)!;
                      setGesture({
                        kind: "move",
                        item,
                        day,
                        start: time.start,
                        grab: pointAt(event).minute - time.start,
                        x: event.clientX,
                        y: event.clientY,
                        moved: false,
                      });
                    }}
                    onClick={() => {
                      if (dragged.current) dragged.current = false;
                      else void navigate(pageRoute(item.row.space, item.row.id));
                    }}
                    px={4}
                    style={{
                      position: "absolute",
                      display: "flex",
                      flexDirection: "column",
                      justifyContent: "flex-start",
                      textAlign: "left",
                      top: (start / 60) * HOUR + 1,
                      height,
                      left: `calc(${(column / count) * 100}% + 2px)`,
                      width: `calc(${100 / count}% - 4px)`,
                      overflow: "hidden",
                      borderRadius: 4,
                      background: "var(--mantine-primary-color-filled)",
                      color: "var(--mantine-primary-color-contrast)",
                      boxShadow: active
                        ? "var(--mantine-shadow-md)"
                        : column > 0
                          ? "0 0 0 1px var(--mantine-color-body)"
                          : undefined,
                      opacity: active && gesture.moved ? 0.85 : undefined,
                      cursor: editable ? (active && gesture.moved ? "grabbing" : "pointer") : undefined,
                      touchAction: editable ? "pan-y" : undefined,
                      zIndex: active ? 2 : 1,
                    }}
                  >
                    <Text size="xs" lh={1.25} pt={2} truncate={!tall} style={{ wordBreak: "break-word" }}>
                      <Text span inherit fw={600}>
                        {pageTitle(item.row)}
                      </Text>
                      {tall ? <br /> : ", "}
                      <Text span inherit data-event-time>
                        {clock(start)}
                        {!timedOf(item.value)!.open || (active && gesture.kind === "resize") ? ` – ${clock(end)}` : ""}
                      </Text>
                    </Text>
                    {editable && (
                      <Box
                        data-event-end
                        onPointerDown={(event) => {
                          if (!drags(event)) return;
                          capture(event);
                          setGesture({ kind: "resize", item, day, start, end, moved: false });
                        }}
                        style={{
                          position: "absolute",
                          left: 0,
                          right: 0,
                          bottom: 0,
                          height: 6,
                          cursor: "ns-resize",
                        }}
                      />
                    )}
                  </UnstyledButton>
                </ContextMenu>
              );
            })}
            {day === today && (
              <Box
                data-now
                style={{
                  position: "absolute",
                  left: 0,
                  right: 0,
                  top: ((now.getHours() * 60 + now.getMinutes()) / 60) * HOUR - 1,
                  height: 2,
                  background: "var(--mantine-color-red-filled)",
                  zIndex: 3,
                  pointerEvents: "none",
                }}
              >
                <Box
                  style={{
                    position: "absolute",
                    left: -5,
                    top: -4,
                    width: 10,
                    height: 10,
                    borderRadius: "50%",
                    background: "var(--mantine-color-red-filled)",
                  }}
                />
              </Box>
            )}
          </Box>
        ))}
      </Box>
    </Box>
  );
}

/** A day's name and date over its column, today's marked, and a "+" for a row on the whole day. */
function DayHead({ day, today, add }: { day: string; today: boolean; add?: () => void }) {
  const date = parseDay(day);
  return (
    <Box
      py={6}
      style={{ borderLeft: BORDER, minWidth: 0, position: "relative", textAlign: "center" }}
      data-day-head={day}
    >
      <Text size="xs" c={today ? "var(--mantine-primary-color-filled)" : "dimmed"} tt="uppercase" truncate>
        {new Intl.DateTimeFormat(language, { weekday: "short" }).format(date)}
      </Text>
      <Text
        component="div"
        size="lg"
        fw={today ? 700 : 500}
        mx="auto"
        w={34}
        h={34}
        lh="34px"
        style={{
          borderRadius: "50%",
          background: today ? "var(--mantine-primary-color-filled)" : undefined,
          color: today ? "var(--mantine-primary-color-contrast)" : undefined,
        }}
      >
        {date.getDate()}
      </Text>
      {add && (
        <ActionIcon
          variant="subtle"
          color="gray"
          size="xs"
          aria-label={t("database.newRowOn", { day })}
          onClick={add}
          style={{ position: "absolute", top: 4, right: 4 }}
        >
          <IconPlus size={12} />
        </ActionIcon>
      )}
    </Box>
  );
}

/** The bars above the grid, in lanes, and where one is dropped on another day. */
function AllDay({
  days,
  lanes,
  editable,
  drop,
  children,
}: {
  days: string[];
  lanes: number;
  editable: boolean;
  drop: (id: string, day: string) => void;
  children: ReactNode;
}) {
  const [over, setOver] = useState<number | null>(null);
  const dayAt = (element: HTMLElement, x: number) => {
    const rect = element.getBoundingClientRect();
    return Math.min(days.length - 1, Math.max(0, Math.floor(((x - rect.left) / rect.width) * days.length)));
  };
  return (
    <Box
      data-all-day
      style={{
        gridColumn: "2 / -1",
        display: "grid",
        gridTemplateColumns: `repeat(${days.length}, minmax(0, 1fr))`,
        gridTemplateRows: `repeat(${lanes}, ${BAR}px)`,
        rowGap: 2,
        paddingBottom: 4,
        paddingTop: 2,
      }}
      onDragOver={(event) => {
        if (!editable || !event.dataTransfer.types.includes("application/x-sodeli-row")) return;
        event.preventDefault();
        setOver(dayAt(event.currentTarget, event.clientX));
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(null);
      }}
      onDrop={(event) => {
        event.preventDefault();
        setOver(null);
        const id = event.dataTransfer.getData("application/x-sodeli-row");
        if (id) drop(id, days[dayAt(event.currentTarget, event.clientX)]!);
      }}
    >
      {days.map((day, index) => (
        <Box
          key={day}
          style={{
            gridColumn: index + 1,
            gridRow: "1 / -1",
            borderLeft: BORDER,
            margin: "-2px 0 -4px",
            background: over === index ? "var(--mantine-primary-color-light)" : undefined,
          }}
        />
      ))}
      {children}
    </Box>
  );
}
