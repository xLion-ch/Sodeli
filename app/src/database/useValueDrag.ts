import { type DatabaseData, moveColumn } from "../store/databases";
import { useStore } from "../store/useStore";
import { type Column, columnName, columnsOf, movableKeys } from "./columns";
import { useColumnDrag } from "./useColumnDrag";

/**
 * Moving a database's columns by the values a board's, a gallery's or a list's rows show: a value dragged onto
 * another, on any row, puts its column beside that one, for every view, as a table's headers do. `axis` is the way
 * the values follow each other. One drag for the whole view, so that a value lands on another row's too.
 */
export function useValueDrag(data: DatabaseData, editable: boolean, axis: "x" | "y") {
  const store = useStore();
  const drag = useColumnDrag(
    movableKeys(columnsOf(data)),
    (key, before, after) => void moveColumn(store, data.database.space, data.database.id, key, before, after),
    axis,
  );
  /** What a shown value of a column gets: dragging it, landing beside it, and the line where it would land. */
  return (column: Column) => {
    if (!editable || column.kind === "reverse") return {};
    return {
      ...drag.dragProps(column.key),
      "data-value-of": columnName(column, ""),
      style: { cursor: "grab", boxShadow: drag.dropLine(column.key) },
    };
  };
}
