/**
 * Hybrid logical clocks: the stamps that order changes for "the latest change wins", per field (merge.ts). A stamp is
 * the wall time in milliseconds, a counter for changes within the same millisecond, and the node (the device's local
 * store) that made it, so that no two stamps are equal and every device orders them the same way. Stamps compare as
 * strings: every part has a fixed width.
 *
 * A clock never goes back: each stamp is later than the clock's last one and than every stamp it received, so a
 * change made after seeing another always wins over it, even if this device's clock is behind.
 */

const WALL_DIGITS = 15;
const COUNTER_DIGITS = 4;
const COUNTER_MAX = 36 ** COUNTER_DIGITS - 1;

export const STAMP = /^\d{15}-[0-9a-z]{4}-[0-9a-f]{16}$/;

export interface Stamp {
  wall: number;
  counter: number;
  node: string;
}

export function format({ wall, counter, node }: Stamp): string {
  return `${String(wall).padStart(WALL_DIGITS, "0")}-${counter.toString(36).padStart(COUNTER_DIGITS, "0")}-${node}`;
}

export function parse(stamp: string): Stamp {
  if (!STAMP.test(stamp)) throw new Error(`Not a stamp: ${stamp}`);
  const [wall, counter, node] = stamp.split("-") as [string, string, string];
  return { wall: Number(wall), counter: parseInt(counter, 36), node };
}

/** The next stamp of `node`, after its clock's `last` (null for a new one), at wall time `now`. */
export function tick(last: string | null, node: string, now: number): string {
  const previous = last === null ? null : parse(last);
  if (previous === null || now > previous.wall) return format({ wall: now, counter: 0, node });
  return next(previous.wall, previous.counter, node);
}

/** The clock after receiving `stamp` from elsewhere: the later of the two. */
export function receive(last: string | null, stamp: string, node: string): string {
  const received = parse(stamp);
  if (last !== null && last >= format({ ...received, node: "f".repeat(16) })) return last;
  return format({ wall: received.wall, counter: received.counter, node });
}

function next(wall: number, counter: number, node: string): string {
  return counter < COUNTER_MAX
    ? format({ wall, counter: counter + 1, node })
    : format({ wall: wall + 1, counter: 0, node });
}

/** A new node's id: 16 hex digits. */
export function newNode(): string {
  return [...crypto.getRandomValues(new Uint8Array(8))].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
