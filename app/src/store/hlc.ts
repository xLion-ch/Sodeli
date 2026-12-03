/**
 * Hybrid logical clocks: the stamps that order changes for "the latest change wins", per field (merge.ts). A stamp is
 * the wall time in milliseconds, a counter for changes within the same millisecond, and the node (the device's local
 * store) that made it, so that no two stamps are equal and every device orders them the same way. Stamps compare as
 * strings: every part has a fixed width.
 *
 * A clock never goes back: each stamp is later than the clock's last one and than every stamp it received, so a
 * change made after seeing another always wins over it, even if this device's clock is behind.
 *
 * Except from a time no honest clock is at: a stamp more than MAX_AHEAD_MS past the wall time. A clock that took one
 * would stamp in that future from then on, and one at the last possible stamp would have none left: every later
 * change would fail, on every device that synced it. So a clock doesn't take such a stamp from elsewhere, and one
 * that holds it already starts again from the wall time. Only once the device knows the server's time, though: before,
 * its own clock may be the one that's off. The server refuses such stamps too (ChangesInput.php); this is for what an
 * older one let through.
 */

const WALL_DIGITS = 15;
const COUNTER_DIGITS = 4;
const COUNTER_MAX = 36 ** COUNTER_DIGITS - 1;

export const STAMP = /^\d{15}-[0-9a-z]{4}-[0-9a-f]{16}$/;

/** How far a stamp may be past the wall time: a day, for a clock that's off. */
export const MAX_AHEAD_MS = 24 * 60 * 60 * 1000;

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

/**
 * The next stamp of `node`, after its clock's `last` (null for a new one), at wall time `now`, which is `known` once
 * the server's time corrects it: then a `last` too far ahead of it is let go.
 */
export function tick(last: string | null, node: string, now: number, known = true): string {
  const previous = last === null ? null : parse(last);
  if (previous === null || now > previous.wall || (known && previous.wall > now + MAX_AHEAD_MS))
    return format({ wall: now, counter: 0, node });
  return next(previous.wall, previous.counter, node);
}

/**
 * The clock after receiving `stamp` from elsewhere, at wall time `now`: the later of the two, unless the stamp is
 * too far ahead to take (MAX_AHEAD_MS). `now` is null while the server's time isn't known: then any stamp is taken.
 */
export function receive(last: string | null, stamp: string, node: string, now: number | null): string | null {
  const received = parse(stamp);
  if (now !== null && received.wall > now + MAX_AHEAD_MS) return last;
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
