/**
 * A table block's content, as BlockNote has it: `{type: "tableContent", headerRows, rows: [{cells}]}`, each cell its
 * inline content, or a `tableCell` with it in `content`. Other blocks' content is the inline content itself.
 */
export interface Table {
  /** How many of the first rows are headers. */
  headerRows: number;
  /** Rows of cells, each cell its inline content. */
  rows: unknown[][][];
}

/** A block's content as a table, or null if it isn't one. */
export function tableOf(content: unknown): Table | null {
  if (typeof content !== "object" || content === null || Array.isArray(content)) return null;
  const { type, rows, headerRows } = content as { type?: unknown; rows?: unknown; headerRows?: unknown };
  if (type !== "tableContent" || !Array.isArray(rows)) return null;
  return {
    headerRows: typeof headerRows === "number" ? headerRows : 0,
    rows: rows.map((row: unknown) => {
      const cells = (row as { cells?: unknown } | null)?.cells;
      return Array.isArray(cells) ? cells.map(cellContent) : [];
    }),
  };
}

function cellContent(cell: unknown): unknown[] {
  if (Array.isArray(cell)) return cell;
  const content = (cell as { type?: unknown; content?: unknown } | null)?.content;
  return Array.isArray(content) ? content : [];
}

/** A block's content with each table cell's inline content changed by `map`, or as it is if it isn't a table. */
export function mapTableCells(content: unknown, map: (cell: unknown[]) => unknown[]): unknown {
  if (!tableOf(content)) return content;
  const table = content as { rows: { cells?: unknown }[] };
  return {
    ...table,
    rows: table.rows.map((row) => ({
      ...row,
      cells: Array.isArray(row?.cells)
        ? row.cells.map((cell: unknown) =>
            Array.isArray(cell) ? map(cell) : { ...(cell as object), content: map(cellContent(cell)) },
          )
        : [],
    })),
  };
}

/** Every inline item of a block's content: its own, or a table's, cell after cell. */
export function inlineItems(content: unknown): unknown[] {
  if (Array.isArray(content)) return content;
  return tableOf(content)?.rows.flat(2) ?? [];
}
