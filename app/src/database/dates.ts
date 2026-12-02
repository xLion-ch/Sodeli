import type { DateValue } from "../store/databases";

/**
 * A date property's values: a day ("2026-11-30"), or a day and a time with the offset from UTC it was entered at
 * ("2026-11-30T14:30+01:00"), shown in the device's own time zone.
 */

const pad = (n: number) => String(n).padStart(2, "0");

/** A local day as "YYYY-MM-DD". */
export function dayString(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** A day ("YYYY-MM-DD") as a local Date at midnight. */
export function parseDay(day: string): Date {
  const [year, month, date] = day.split("-").map(Number);
  return new Date(year!, month! - 1, date!);
}

export function hasTime(value: string): boolean {
  return value.includes("T");
}

/** The moment a value stands for: a day's local midnight, or its time. */
export function instant(value: string): Date {
  return hasTime(value) ? new Date(value) : parseDay(value);
}

/** The local day a value falls on, as "YYYY-MM-DD". */
export function dayOf(value: string): string {
  return hasTime(value) ? dayString(new Date(value)) : value;
}

/** A value's local time as "HH:mm", or null for a day. */
export function timeOf(value: string): string | null {
  if (!hasTime(value)) return null;
  const date = new Date(value);
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** A day with a local time ("HH:mm"), or without one (null), stored with the offset this device has then. */
export function compose(day: string, time: string | null): string {
  if (time === null) return day;
  const [hours, minutes] = time.split(":").map(Number);
  const date = parseDay(day);
  date.setHours(hours ?? 0, minutes ?? 0);
  const offset = -date.getTimezoneOffset();
  const sign = offset >= 0 ? "+" : "-";
  return `${day}T${pad(hours ?? 0)}:${pad(minutes ?? 0)}${sign}${pad(Math.floor(Math.abs(offset) / 60))}:${pad(Math.abs(offset) % 60)}`;
}

/** A value as the language writes it: "30 Nov 2026", "30 Nov 2026, 14:30". */
export function formatDate(value: string, locale: string): string {
  const options: Intl.DateTimeFormatOptions = hasTime(value)
    ? { dateStyle: "medium", timeStyle: "short" }
    : { dateStyle: "medium" };
  return new Intl.DateTimeFormat(locale, options).format(instant(value));
}

/** A date property's value, with its end if it has one. */
export function formatDateValue(value: DateValue, locale: string): string {
  return value.end
    ? `${formatDate(value.start, locale)} → ${formatDate(value.end, locale)}`
    : formatDate(value.start, locale);
}

/** The local days a value spans, first and last, as "YYYY-MM-DD"; an end before the start counts as none. */
export function daysOf(value: DateValue): { first: string; last: string } {
  const first = dayOf(value.start);
  const last = value.end ? dayOf(value.end) : first;
  return { first, last: last < first ? first : last };
}

/** The day `days` after a day ("YYYY-MM-DD"), before it if negative. */
export function addDays(day: string, days: number): string {
  const date = parseDay(day);
  date.setDate(date.getDate() + days);
  return dayString(date);
}

/** Days from one day to another ("YYYY-MM-DD"), negative if it's earlier. */
export function daysBetween(from: string, to: string): number {
  return Math.round((parseDay(to).getTime() - parseDay(from).getTime()) / 86_400_000);
}

/** A date moved by whole days, with its times and its length kept. */
export function shiftDate(value: DateValue, days: number): DateValue {
  const shift = (one: string) => compose(addDays(dayOf(one), days), timeOf(one));
  return { start: shift(value.start), end: value.end ? shift(value.end) : null };
}

/** The week a day is in, Monday first, seven days ("YYYY-MM-DD"). */
export function weekOf(day: string): string[] {
  const start = addDays(day, -((parseDay(day).getDay() + 6) % 7));
  return Array.from({ length: 7 }, (_, index) => addDays(start, index));
}

/** The weeks of a month's calendar, Monday first, each seven days ("YYYY-MM-DD"), from the month's first day. */
export function monthWeeks(month: string): string[][] {
  const first = parseDay(month);
  first.setDate(1);
  const start = addDays(dayString(first), -((first.getDay() + 6) % 7));
  const last = new Date(first.getFullYear(), first.getMonth() + 1, 0);
  const weeks: string[][] = [];
  for (let day = start; day <= dayString(last); day = addDays(day, 7)) {
    weeks.push(Array.from({ length: 7 }, (_, index) => addDays(day, index)));
  }
  return weeks;
}

/**
 * The days a relative date stands for (store/views.ts's RELATIVE), from `today` ("YYYY-MM-DD"), first and last; null
 * for one that isn't.
 */
export function relativeDays(relative: string, today: string): { first: string; last: string } | null {
  const match = /^(day|week|month|next|past):(-?\d+)$/.exec(relative);
  if (!match) return null;
  const n = Number(match[2]);
  switch (match[1]) {
    case "day": {
      const day = addDays(today, n);
      return { first: day, last: day };
    }
    case "week": {
      const week = weekOf(addDays(today, 7 * n));
      return { first: week[0]!, last: week[6]! };
    }
    case "month": {
      const date = parseDay(today);
      return {
        first: dayString(new Date(date.getFullYear(), date.getMonth() + n, 1)),
        last: dayString(new Date(date.getFullYear(), date.getMonth() + n + 1, 0)),
      };
    }
    case "next":
      return n < 0 ? null : { first: today, last: addDays(today, n) };
    default:
      return n < 0 ? null : { first: addDays(today, -n), last: today };
  }
}
