import { type FocusEvent, type PointerEvent, useState } from "react";
import { type CellValue, type DatabaseData, isEmpty, moveColumn, type Row } from "../store/databases";
import { useStore } from "../store/useStore";
import { type Column, columnName, columnsOf, columnType, movableKeys, valueOf } from "./columns";
import { useColumnDrag } from "./useColumnDrag";

/** Whether a value shows on a board's, a gallery's or a list's row: one that's set, and a checkbox even unticked. */
function shownOnCard(column: Column, value: CellValue): boolean {
  return columnType(column) === "checkbox" || !isEmpty(value);
}

/**
 * The values a row shows while one of them is being edited: those it showed as the focus came in, so that a value
 * emptied as it's typed stays until the focus leaves the row. `hold` gives the row's element what tracks the focus,
 * and whether a column is held.
 */
export function useFocusHold() {
  const [held, setHeld] = useState<{ row: string; keys: string[] } | null>(null);
  return (row: string, shown: string[]) => ({
    held: (key: string) => held?.row === row && held.keys.includes(key),
    props: {
      onFocus: () => {
        if (held?.row !== row) setHeld({ row, keys: shown });
      },
      onBlur: (event: FocusEvent<HTMLElement>) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setHeld(null);
      },
    },
  });
}

/**
 * The values a board's, a gallery's or a list's row shows, of `columns` but the title, while the focus is in them too;
 * `props` go on the row's element.
 */
export function shownValues(
  data: DatabaseData,
  row: Row,
  columns: Column[],
  hold: ReturnType<typeof useFocusHold>,
): { columns: Column[]; props: ReturnType<ReturnType<typeof useFocusHold>>["props"] } {
  const others = columns.filter((column) => column.kind !== "title");
  const set = others.filter((column) => shownOnCard(column, valueOf(data, row, column)));
  const focus = hold(
    row.id,
    set.map((column) => column.key),
  );
  return { columns: others.filter((column) => set.includes(column) || focus.held(column.key)), props: focus.props };
}

/**
 * Whether a pointer went down in a field being edited, where it selects text rather than drags. A field without the
 * focus still drags its value, as the first press focuses it.
 */
export function inField(event: PointerEvent<HTMLElement>): boolean {
  const field = event.target instanceof Element ? event.target.closest("input, textarea") : null;
  return field !== null && field === document.activeElement;
}

/**
 * Moving a database's columns by the values a board's, a gallery's or a list's rows show: a value dragged onto
 * another, on any row, puts its column beside that one, for every view, as a table's headers do. `axis` is the way
 * the values follow each other. One drag for the whole view, so that a value lands on another row's too. A value is
 * edited in place too: pressed in its field while that's edited, it doesn't drag.
 */
export function useValueDrag(data: DatabaseData, editable: boolean, axis: "x" | "y") {
  const store = useStore();
  const drag = useColumnDrag(
    movableKeys(columnsOf(data)),
    (key, before, after) => void moveColumn(store, data.database.space, data.database.id, key, before, after),
    axis,
  );
  const [typing, setTyping] = useState(false);
  /** What a shown value of a column gets: dragging it, landing beside it, and the line where it would land. */
  return (column: Column) => {
    if (!editable || column.kind === "reverse") return {};
    return {
      ...drag.dragProps(column.key),
      draggable: !typing,
      onPointerDownCapture: (event: PointerEvent<HTMLElement>) => setTyping(inField(event)),
      "data-value-of": columnName(column, ""),
      style: { cursor: "grab", boxShadow: drag.dropLine(column.key) },
    };
  };
}
