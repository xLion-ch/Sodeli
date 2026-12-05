import {
  Badge,
  Box,
  Button,
  Group,
  Menu,
  Paper,
  ScrollArea,
  SegmentedControl,
  Stack,
  Text,
  UnstyledButton,
} from "@mantine/core";
import { IconPlus } from "@tabler/icons-react";
import { useNavigate } from "@tanstack/react-router";
import { usePageRoute } from "../store/viewing";
import { type TouchEvent, useRef, useState } from "react";
import { phone } from "../installed";
import { PageIcon } from "../components/PageIcon";
import { pageTitle } from "../components/pageTitle";
import { t } from "../i18n";
import {
  type CellValue,
  type DatabaseData,
  moveOption,
  moveRow,
  type Row,
  setCell,
  updateProperty,
} from "../store/databases";
import { useStore } from "../store/useStore";
import { Cell } from "./Cell";
import { ContextMenu } from "../components/ContextMenu";
import { RowMenuItems } from "./TableView";
import { type Column, columnName, valueOf } from "./columns";
import { useColumnDrag } from "./useColumnDrag";
import { inField, shownValues, useFocusHold, useValueDrag } from "./useValueDrag";

/**
 * Rows as cards in columns, one per option of a select (and one for none): dragging a card to another column sets
 * its option, and onto another card puts it before that one, where the view isn't sorted. A card's value dragged
 * onto another moves its column, and a column dragged by its name moves among the others: the select's options do.
 * A card's values are edited in place, a checkbox shown even unticked. Its menu moves it to another column too, where
 * dragging doesn't work. A phone shows one column at a time, picked above it or by a swipe across it.
 */
export function BoardView({
  data,
  group,
  columns,
  rows,
  sorted,
  editable,
  newRow,
}: {
  data: DatabaseData;
  /** The select column to group by. */
  group: Column | undefined;
  /** The columns shown on the cards, the title's included. */
  columns: Column[];
  rows: Row[];
  sorted: boolean;
  editable: boolean;
  newRow: (cells: Record<string, CellValue>) => Promise<string>;
}) {
  const store = useStore();
  const dragged = useRef<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const valueDrag = useValueDrag(data, editable, "y");
  const hold = useFocusHold();
  // On a phone, the one column shown, and where a swipe between columns started.
  const [shownLane, setShownLane] = useState<string | null>(null);
  const swipe = useRef<{ x: number; y: number } | null>(null);
  const options = group?.kind === "property" ? group.property.options : [];
  const laneDrag = useColumnDrag(
    options.map((option) => option.id),
    (id, before) => {
      if (group?.kind !== "property") return;
      const property = group.property;
      void updateProperty(store, property.space, property.id, { options: moveOption(property.options, id, before) });
    },
    "x",
  );
  if (!group || group.kind !== "property") {
    return (
      <Text size="sm" c="dimmed" py="md">
        {t("database.boardNeedsSelect")}
      </Text>
    );
  }
  const property = group.property;
  const lanes = [
    { id: "", name: t("database.noValue", { name: property.name || t("database.unnamed") }), color: "gray" },
    ...property.options,
  ];
  const laneOf = (row: Row) => {
    const value = valueOf(data, row, group);
    return typeof value === "string" ? value : "";
  };

  const drop = async (lane: string, before: Row | null) => {
    const id = dragged.current;
    dragged.current = null;
    setOver(null);
    if (!id) return;
    const row = data.rows.find((candidate) => candidate.id === id);
    if (!row) return;
    if (laneOf(row) !== lane) await setCell(store, row.space, row.id, property.id, lane === "" ? null : lane);
    if (before && !sorted && before.id !== id) {
      const others = data.rows.filter((candidate) => candidate.id !== id);
      const index = others.findIndex((candidate) => candidate.id === before.id);
      await moveRow(store, row.space, id, others[index - 1]?.id ?? null, before.id);
    }
  };

  const counts = new Map(lanes.map((lane) => [lane.id, rows.filter((row) => laneOf(row) === lane.id).length]));
  // A phone's column: the one picked, else the first with cards.
  const current =
    lanes.find((lane) => lane.id === shownLane) ?? lanes.find((lane) => (counts.get(lane.id) ?? 0) > 0) ?? lanes[0]!;
  const step = (by: number) => {
    const next = lanes[lanes.indexOf(current) + by];
    if (next) setShownLane(next.id);
  };
  // A swipe sideways across the column, not from the screen's edges, which are the app's (useEdgeSwipe).
  const swipeProps = {
    onTouchStart: (event: TouchEvent) => {
      const touch = event.touches[0];
      const edge = touch && (touch.clientX < 30 || touch.clientX > window.innerWidth - 30);
      swipe.current = touch && event.touches.length === 1 && !edge ? { x: touch.clientX, y: touch.clientY } : null;
    },
    onTouchEnd: (event: TouchEvent) => {
      const touch = event.changedTouches[0];
      const from = swipe.current;
      swipe.current = null;
      if (!from || !touch) return;
      const dx = touch.clientX - from.x;
      if (Math.abs(dx) > 50 && Math.abs(dx) > 2 * Math.abs(touch.clientY - from.y)) step(dx < 0 ? 1 : -1);
    },
  };
  const shown = phone ? [current] : lanes;

  const board = (
    <Group align="flex-start" wrap="nowrap" gap="sm" pb="sm" data-board {...(phone ? swipeProps : {})}>
      {shown.map((lane) => {
        const cards = rows.filter((row) => laneOf(row) === lane.id);
        // The options' lanes move, by their names, the one of rows without an option stays first.
        const movable = editable && lane.id !== "";
        const target = movable ? laneDrag.targetProps(lane.id) : undefined;
        return (
          <Stack
            key={lane.id}
            gap={6}
            w={phone ? "100%" : 260}
            p={6}
            data-lane={lane.name}
            style={{
              flex: "none",
              borderRadius: "var(--mantine-radius-md)",
              background:
                over === lane.id ? "var(--mantine-primary-color-light)" : "var(--mantine-color-default-hover)",
              boxShadow: movable ? laneDrag.dropLine(lane.id) : undefined,
            }}
            onDragOver={(event) => {
              target?.onDragOver(event);
              if (!editable || dragged.current === null) return;
              event.preventDefault();
              setOver(lane.id);
            }}
            onDragLeave={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(null);
            }}
            onDrop={(event) => {
              target?.onDrop(event);
              event.preventDefault();
              void drop(lane.id, null);
            }}
          >
            <Group
              gap={6}
              px={4}
              {...(movable ? laneDrag.sourceProps(lane.id) : {})}
              aria-label={movable ? t("database.moveGroup", { name: lane.name || t("database.unnamed") }) : undefined}
              style={{ cursor: movable ? "grab" : undefined }}
            >
              <Badge color={lane.color} variant="light" tt="none" fw={500}>
                {lane.name || t("database.unnamed")}
              </Badge>
              <Text size="xs" c="dimmed">
                {cards.length}
              </Text>
            </Group>
            {cards.map((row) => (
              <Card
                key={row.id}
                data={data}
                row={row}
                columns={columns.filter((column) => column.key !== group.key)}
                editable={editable}
                valueDrag={valueDrag}
                hold={hold}
                onDragStart={() => {
                  dragged.current = row.id;
                }}
                onDrop={() => void drop(lane.id, row)}
                // Where dragging doesn't work: from its menu, to the end of another column.
                moves={lanes.filter((other) => other.id !== lane.id)}
                onMove={(to) => void setCell(store, row.space, row.id, property.id, to === "" ? null : to)}
              />
            ))}
            {editable && (
              <Button
                variant="subtle"
                color="gray"
                size="xs"
                leftSection={<IconPlus size={14} />}
                justify="flex-start"
                onClick={() => void newRow(lane.id === "" ? {} : { [property.id]: lane.id })}
              >
                {t("database.newRow")}
              </Button>
            )}
          </Stack>
        );
      })}
    </Group>
  );
  if (!phone) {
    return (
      <ScrollArea type="auto" offsetScrollbars>
        {board}
      </ScrollArea>
    );
  }
  return (
    <Stack gap="xs">
      <ScrollArea type="never">
        <SegmentedControl
          size="xs"
          aria-label={t("database.boardColumns")}
          value={current.id}
          onChange={setShownLane}
          data={lanes.map((lane) => ({
            value: lane.id,
            label: `${lane.name || t("database.unnamed")} ${counts.get(lane.id) ?? 0}`,
          }))}
          data-board-lanes
        />
      </ScrollArea>
      {board}
    </Stack>
  );
}

function Card({
  data,
  row,
  columns,
  editable,
  valueDrag,
  hold,
  onDragStart,
  onDrop,
  moves,
  onMove,
}: {
  data: DatabaseData;
  row: Row;
  columns: Column[];
  editable: boolean;
  valueDrag: ReturnType<typeof useValueDrag>;
  hold: ReturnType<typeof useFocusHold>;
  onDragStart: () => void;
  onDrop: () => void;
  /** The other columns, which the card's menu moves it to. */
  moves: { id: string; name: string; color: string }[];
  onMove: (lane: string) => void;
}) {
  const navigate = useNavigate();
  const pageRoute = usePageRoute();
  const { columns: shown, props } = shownValues(data, row, columns, hold);
  // Pressed in a value's field, the card doesn't drag: its text is selected.
  const [typing, setTyping] = useState(false);
  return (
    <ContextMenu
      items={
        <RowMenuItems row={row} editable={editable}>
          {editable && moves.length > 0 && (
            <>
              <Menu.Label>{t("database.moveToColumn")}</Menu.Label>
              {moves.map((lane) => (
                <Menu.Item
                  key={lane.id}
                  leftSection={<Box w={10} h={10} bg={`${lane.color}.5`} style={{ borderRadius: "50%" }} />}
                  onClick={() => onMove(lane.id)}
                >
                  {lane.name || t("database.unnamed")}
                </Menu.Item>
              ))}
            </>
          )}
        </RowMenuItems>
      }
    >
      <Paper
        withBorder
        p="xs"
        draggable={editable && !typing}
        onPointerDownCapture={(event) => setTyping(inField(event))}
        {...props}
        data-card={row.title}
        onDragStart={(event) => {
          event.dataTransfer.effectAllowed = "move";
          event.dataTransfer.setData("text/plain", pageTitle(row));
          onDragStart();
        }}
        onDrop={(event) => {
          event.preventDefault();
          event.stopPropagation();
          onDrop();
        }}
      >
        <UnstyledButton onClick={() => void navigate(pageRoute(row.space, row.id))} style={{ width: "100%" }}>
          <Group gap={6} wrap="nowrap">
            <PageIcon icon={row.icon} />
            <Text size="sm" fw={500} truncate c={row.title.trim() === "" ? "dimmed" : undefined}>
              {pageTitle(row)}
            </Text>
          </Group>
        </UnstyledButton>
        {shown.map((column) => (
          <Box key={column.key} title={columnName(column, "")} {...valueDrag(column)}>
            <Cell data={data} row={row} column={column} editable={editable} imageSize={72} />
          </Box>
        ))}
      </Paper>
    </ContextMenu>
  );
}
