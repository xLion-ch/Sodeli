/**
 * A link's end as people choose it, a day ("YYYY-MM-DD", as the date pickers give it), and as the server keeps it, a
 * moment: the midnight after that day, here.
 */

/** When a link chosen to end on `day` ends: the midnight after it, in this device's time zone. */
export function endOfDay(day: string): number {
  const [year, month, date] = day.split("-").map(Number);
  return new Date(year!, month! - 1, date! + 1).getTime();
}

/** The day a link ends on, from its end (ISO 8601): the day before the midnight it ends at. */
export function dayOf(expiresAt: string): string {
  return localDay(new Date(Date.parse(expiresAt) - 1));
}

/** A moment's day, here, as the date pickers give a day. */
export function localDay(date: Date): string {
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map((part) => String(part).padStart(2, "0"))
    .join("-");
}

/** The last day a link may end on: a year from today, as the server allows. */
export function yearAhead(now: Date = new Date()): string {
  return localDay(new Date(now.getFullYear() + 1, now.getMonth(), now.getDate()));
}

/** Today, as the date pickers give a day. */
export function today(now: Date = new Date()): string {
  return localDay(now);
}
