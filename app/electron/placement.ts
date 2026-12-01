/**
 * Where the window opens: where the user last left it, moved onto a display if that one is gone, as PDFLion's
 * placement.js. Free of Electron imports, so the unit tests run it under plain Node.
 */
export interface Rectangle {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Placement {
  /** The window's normal (unmaximized) bounds. */
  bounds: Rectangle;
  maximized: boolean;
}

/** How far each cascaded window sits from the one before: about a title bar. */
export const CASCADE_STEP = 28;

/** A placement as settings.json stores it, or null for anything malformed. */
export function parsePlacement(value: unknown): Placement | null {
  if (typeof value !== "object" || value === null) return null;
  const { x, y, width, height, maximized } = value as Record<string, unknown>;
  if (![x, y, width, height].every(Number.isSafeInteger)) return null;
  const bounds = { x, y, width, height } as Rectangle;
  if (bounds.width <= 0 || bounds.height <= 0) return null;
  return { bounds, maximized: maximized === true };
}

/**
 * The bounds for a new window: where `remembered` was, on the display that showed most of it, moved and shrunk to
 * fit that display's work area. With nothing remembered, or no display left there, centred on the primary display.
 * Stepped down and to the right of any window already in that place.
 *
 * @param workAreas the displays' work areas, primary first
 * @param occupied the bounds of the windows already open
 */
export function placeWindow(
  remembered: Rectangle | null,
  defaultSize: { width: number; height: number },
  workAreas: Rectangle[],
  occupied: Rectangle[],
): Rectangle {
  const display = remembered ? largestOverlap(remembered, workAreas) : undefined;
  const area = display ?? workAreas[0];
  if (!area) return { x: 0, y: 0, ...defaultSize };
  const bounds =
    display && remembered ? fitInside(remembered, area) : fitInside(centerIn(remembered ?? defaultSize, area), area);
  return cascade(bounds, area, occupied);
}

function largestOverlap(bounds: Rectangle, areas: Rectangle[]): Rectangle | undefined {
  let best: Rectangle | undefined;
  let bestOverlap = 0;
  for (const area of areas) {
    const overlap = intersection(bounds, area);
    if (overlap > bestOverlap) {
      best = area;
      bestOverlap = overlap;
    }
  }
  return best;
}

function intersection(a: Rectangle, b: Rectangle): number {
  const width = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const height = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return width > 0 && height > 0 ? width * height : 0;
}

function centerIn({ width, height }: { width: number; height: number }, area: Rectangle): Rectangle {
  return {
    x: area.x + Math.round((area.width - width) / 2),
    y: area.y + Math.round((area.height - height) / 2),
    width,
    height,
  };
}

/** `bounds`, shrunk and moved as little as needed to lie within `area`. */
function fitInside(bounds: Rectangle, area: Rectangle): Rectangle {
  const width = Math.min(bounds.width, area.width);
  const height = Math.min(bounds.height, area.height);
  return {
    x: clamp(bounds.x, area.x, area.x + area.width - width),
    y: clamp(bounds.y, area.y, area.y + area.height - height),
    width,
    height,
  };
}

/** Steps `bounds` down and right while another window has the same corner, starting over past the area's edge. */
function cascade(bounds: Rectangle, area: Rectangle, occupied: Rectangle[]): Rectangle {
  let { x, y } = bounds;
  const taken = (other: Rectangle) => other.x === x && other.y === y;
  // At most one step per open window, so starting over can't loop forever.
  for (let steps = 0; steps <= occupied.length && occupied.some(taken); steps++) {
    x += CASCADE_STEP;
    y += CASCADE_STEP;
    if (x + bounds.width > area.x + area.width || y + bounds.height > area.y + area.height) ({ x, y } = area);
  }
  return { ...bounds, x, y };
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(value, max));
}
