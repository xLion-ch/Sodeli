/**
 * Fractional position keys: the order of a parent's children (blocks in a page, pages in the tree). Each child has a
 * key, its siblings sort by it, and inserting or moving one sets its own key between its new neighbours', so it
 * changes no other record and concurrent inserts both survive. Two devices may pick the same key for the same place:
 * the record ids then break the tie (compare()).
 *
 * Keys are strings of base-62 digits in ASCII order, read as fractions after a point, which never end in "0", so that
 * there is always room between two of them. Appending or prepending steps a digit, so a key grows by a digit about
 * every 31 inserts at the same end: a page of 1000 blocks typed in order has keys of 33 characters.
 */

const DIGITS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
const BASE = DIGITS.length;

export const POSITION = /^[0-9A-Za-z]*[1-9A-Za-z]$/;

/** A key between `before` and `after`, either of which may be null for the start or the end. */
export function positionBetween(before: string | null, after: string | null): string {
  if (before !== null && !POSITION.test(before)) throw new Error(`Not a position: ${before}`);
  if (after !== null && !POSITION.test(after)) throw new Error(`Not a position: ${after}`);
  if (before !== null && after !== null && before >= after) throw new Error(`${before} isn't before ${after}`);
  if (before === null && after === null) return DIGITS[BASE / 2]!;
  // At either end, the next digit up or down, so that appending or prepending keeps the keys short.
  if (after === null) return increment(before!);
  if (before === null) return decrement(after);
  return midpoint(before, after);
}

/** `n` keys in order between `before` and `after`, for inserting several records at once. */
export function positionsBetween(before: string | null, after: string | null, n: number): string[] {
  const keys: string[] = [];
  let previous = before;
  for (let i = 0; i < n; i++) {
    previous = positionBetween(previous, after);
    keys.push(previous);
  }
  return keys;
}

/** Sorts siblings: by position, and by id where two devices picked the same position. */
export function compare(a: { position: string; id: string }, b: { position: string; id: string }): number {
  if (a.position !== b.position) return a.position < b.position ? -1 : 1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/** A short key after `a`. */
function increment(a: string): string {
  if (a === "") return DIGITS[BASE / 2]!;
  const digit = DIGITS.indexOf(a[0]!);
  return digit < BASE - 1 ? DIGITS[digit + 1]! : DIGITS[BASE - 1]! + increment(a.slice(1));
}

/** A short key before `b`, which never ends in "0". */
function decrement(b: string): string {
  const digit = DIGITS.indexOf(b[0]!);
  if (digit > 1) return DIGITS[digit - 1]!;
  if (digit === 1) return b.length > 1 ? DIGITS[1]! : DIGITS[0]! + DIGITS[BASE - 1]!;
  return DIGITS[0]! + decrement(b.slice(1));
}

/** A key between a ("" for 0) and b (null for 1). */
function midpoint(a: string, b: string | null): string {
  if (b !== null) {
    // The common prefix stays, and the rest is placed between the rests.
    let n = 0;
    while ((a[n] ?? "0") === b[n]) n++;
    if (n > 0) return b.slice(0, n) + midpoint(a.slice(n), b.slice(n));
  }
  const digitA = a ? DIGITS.indexOf(a[0]!) : 0;
  const digitB = b !== null ? DIGITS.indexOf(b[0]!) : BASE;
  if (digitB - digitA > 1) return DIGITS[Math.round((digitA + digitB) / 2)]!;
  // Adjacent digits: b's first digit alone is between them if b has more digits, else go one digit deeper after a's.
  if (b !== null && b.length > 1) return b[0]!;
  return DIGITS[digitA]! + midpoint(a.slice(1), null);
}
