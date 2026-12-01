import { compose, dayOf, dayString, hasTime, instant, parseDay, timeOf } from "../database/dates";

/**
 * Tasks' due dates: a chip of type "dueDate" in a check list item's text (editor/DueDate.tsx), its date a day
 * ("2026-12-05") or a day and a time with the offset it was entered at ("2026-12-05T14:30+01:00"), as a date
 * property's (database/dates.ts). An unchecked task with one has a reminder, at its time, or at 9:00 on its day.
 */
export const DUE = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}[+-]\d{2}:\d{2})?$/;

/** The hour a task due on a day, without a time, reminds of it. */
export const REMIND_HOUR = 9;

/** The first due date in inline content, or null. */
export function dueIn(content: unknown): string | null {
  if (!Array.isArray(content)) return null;
  for (const item of content as { type?: unknown; props?: { date?: unknown } }[]) {
    const date = item?.type === "dueDate" ? item.props?.date : undefined;
    if (typeof date === "string" && DUE.test(date)) return date;
  }
  return null;
}

/** When a due date reminds, in milliseconds. */
export function remindAt(due: string): number {
  if (hasTime(due)) return instant(due).getTime();
  const day = parseDay(due);
  day.setHours(REMIND_HOUR);
  return day.getTime();
}

/** When a block reminds of its task: an unchecked check list item with a due date. Null for none. */
export function remindAtOf(block: { kind: string; props: Record<string, unknown>; content: unknown }): number | null {
  if (block.kind !== "checkListItem" || block.props.checked === true) return null;
  const due = dueIn(block.content);
  return due === null ? null : remindAt(due);
}

/** Whether a due date is past (a day before today, or a time before now), today, or later. */
export function dueState(due: string, now: Date): "overdue" | "today" | "later" {
  const day = dayOf(due);
  const today = dayString(now);
  if (day < today || (hasTime(due) && instant(due).getTime() < now.getTime())) return "overdue";
  return day === today ? "today" : "later";
}

/** A due date as the language says it: "today", "tomorrow, 14:30", "Fri 11 Dec", "3 Jan 2027". */
export function formatDue(due: string, now: Date, locale: string): string {
  const day = dayOf(due);
  const days = Math.round((parseDay(day).getTime() - parseDay(dayString(now)).getTime()) / 86_400_000);
  let text: string;
  if (Math.abs(days) <= 1) {
    const relative = new Intl.RelativeTimeFormat(locale, { numeric: "auto" }).format(days, "day");
    text = relative.charAt(0).toLocaleUpperCase(locale) + relative.slice(1);
  } else {
    const sameYear = day.slice(0, 4) === dayString(now).slice(0, 4);
    text = new Intl.DateTimeFormat(locale, {
      weekday: Math.abs(days) < 7 ? "short" : undefined,
      day: "numeric",
      month: "short",
      year: sameYear ? undefined : "numeric",
    }).format(parseDay(day));
  }
  const time = timeOf(due);
  return time === null ? text : `${text}, ${time}`;
}

/** A due date in Markdown: "📅 2026-12-05", with its local time: "📅 2026-12-05 14:30". */
export function dueToMarkdown(due: string): string {
  const time = timeOf(due);
  return `📅 ${dayOf(due)}${time === null ? "" : ` ${time}`}`;
}

/** "📅 2026-12-05" or "📅 2026-12-05 14:30" in text, as Markdown writes a due date. */
export const DUE_IN_TEXT = /📅\s?(\d{4}-\d{2}-\d{2})(?:\s(\d{2}:\d{2}))?/u;

/** A due date from Markdown's day and local time. */
export function dueFromText(day: string, time: string | undefined): string | null {
  const due = compose(day, time ?? null);
  return DUE.test(due) && !Number.isNaN(parseDay(day).getTime()) ? due : null;
}
