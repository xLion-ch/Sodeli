import { type DragEvent, useState } from "react";

/** The drag's data: a type of the app's own, which the editor around an inline database doesn't take as text. */
const TYPE = "application/x-sodeli-column";

type Side = "before" | "after";

/**
 * Moving a database's columns by dragging them: a table's headers, the properties on a row's page, and those in a
 * view's list; and its views, in their bar. `order` is every column that moves, in its order (columns.ts's movableKeys), whichever are shown, so
 * that a column dropped beside another lands right beside it; `onMove` gets the columns it goes between (keys, null
 * for the start or the end), as moveColumn takes them. Along `axis` the pointer's half of the column it's over says
 * which side the column lands on.
 */
export function useColumnDrag(
  order: string[],
  onMove: (key: string, before: string | null, after: string | null) => void,
  axis: "x" | "y",
) {
  const [dragged, setDragged] = useState<string | null>(null);
  const [drop, setDrop] = useState<{ key: string; side: Side } | null>(null);
  const end = () => {
    setDragged(null);
    setDrop(null);
  };
  const finish = () => {
    if (dragged !== null && drop !== null && drop.key !== dragged) {
      const others = order.filter((key) => key !== dragged);
      const at = others.indexOf(drop.key) + (drop.side === "after" ? 1 : 0);
      if (others.includes(drop.key) && at !== order.indexOf(dragged))
        onMove(dragged, others[at - 1] ?? null, others[at] ?? null);
    }
    end();
  };

  /** What makes an element the handle a column drags by. */
  const sourceProps = (key: string) => ({
    draggable: true,
    "data-column-drag": key,
    onDragStart: (event: DragEvent<HTMLElement>) => {
      event.stopPropagation();
      event.dataTransfer.effectAllowed = "move";
      event.dataTransfer.setData(TYPE, key);
      setDragged(key);
    },
    onDragEnd: end,
  });

  /** What makes an element the place of a column, where another dragged lands beside it. */
  const targetProps = (key: string) => ({
    onDragOver: (event: DragEvent<HTMLElement>) => {
      if (dragged === null) return;
      event.preventDefault();
      event.stopPropagation();
      event.dataTransfer.dropEffect = "move";
      const rect = event.currentTarget.getBoundingClientRect();
      const side: Side =
        axis === "x"
          ? event.clientX < rect.left + rect.width / 2
            ? "before"
            : "after"
          : event.clientY < rect.top + rect.height / 2
            ? "before"
            : "after";
      if (drop?.key !== key || drop.side !== side) setDrop({ key, side });
    },
    onDrop: (event: DragEvent<HTMLElement>) => {
      if (dragged === null) return;
      event.preventDefault();
      event.stopPropagation();
      finish();
    },
  });

  /** Both: a column that drags by itself, as a table's header. */
  const dragProps = (key: string) => ({ ...sourceProps(key), ...targetProps(key) });

  /** A line in the primary colour where the column dragged would land, as a box shadow. */
  const dropLine = (key: string): string | undefined => {
    if (drop?.key !== key || dragged === key || dragged === null) return undefined;
    const line = "var(--mantine-primary-color-filled)";
    if (axis === "x") return drop.side === "before" ? `inset 2px 0 0 ${line}` : `inset -2px 0 0 ${line}`;
    return drop.side === "before" ? `inset 0 2px 0 ${line}` : `inset 0 -2px 0 ${line}`;
  };

  return { dragProps, sourceProps, targetProps, dropLine };
}
