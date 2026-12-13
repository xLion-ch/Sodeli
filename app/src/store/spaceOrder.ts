import { personalSpace } from "./favorites";
import { compare, positionsBetween, POSITION } from "./position";
import type { LocalStore } from "./store";

/**
 * The account's own order of its spaces in the sidebar, the same on all its devices: a record of type "space-order"
 * per space in its personal space, which no one else reads, as favourites are (favorites.ts), with the space's
 * position (position.ts). Spaces without one, such as one just joined, follow those with one, in their usual order.
 */
const TYPE = "space-order";

function recordId(space: string): string {
  return `o_${space}`;
}

/** Each space's position, by id, for the spaces that have one. */
export async function spacePositions(store: LocalStore): Promise<Map<string, string>> {
  const personal = await personalSpace(store);
  if (personal === null) return new Map();
  const positions = new Map<string, string>();
  for (const record of await store.list(personal, TYPE)) {
    const { space, position } = record.fields;
    if (typeof space === "string" && typeof position === "string" && POSITION.test(position)) {
      positions.set(space, position);
    }
  }
  return positions;
}

/** Spaces in the account's order: those with a position by it, then the others as they came. */
export function inOrder<T extends { id: string }>(spaces: T[], positions: Map<string, string>): T[] {
  const placed = spaces.filter((space) => positions.has(space.id));
  // Two devices may have given two spaces the same position: then by id, the same everywhere.
  placed.sort((a, b) =>
    compare({ position: positions.get(a.id)!, id: a.id }, { position: positions.get(b.id)!, id: b.id }),
  );
  return [...placed, ...spaces.filter((space) => !positions.has(space.id))];
}

/**
 * Moves a space to `index` among the others (`order`, the spaces' ids as the sidebar shows them, without it or with
 * it), and gives every space its position in the new order, so that those without one stay where they're shown.
 * False while the device doesn't know where the order goes.
 */
export async function moveSpace(store: LocalStore, order: string[], space: string, index: number): Promise<boolean> {
  const personal = await personalSpace(store);
  if (personal === null) return false;
  const others = order.filter((id) => id !== space);
  const next = [...others.slice(0, index), space, ...others.slice(index)];
  const positions = positionsBetween(null, null, next.length);
  for (const [at, id] of next.entries()) {
    await store.write(personal, recordId(id), TYPE, { space: id, position: positions[at]! });
  }
  return true;
}
