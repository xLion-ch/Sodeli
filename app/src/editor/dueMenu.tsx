import type { DefaultReactSuggestionItem } from "@blocknote/react";
import type { SuggestionMenuOptions } from "@blocknote/core/extensions";
import { IconCalendarDue, IconCalendarEvent } from "@tabler/icons-react";
import { addDays, compose, dayString, parseDay } from "../database/dates";
import { language, t } from "../i18n";
import { formatDue } from "../store/due";
import { editInsertedDue } from "./dueDates";
import type { Schema } from "./schema";

/** What, typed in a task after a space, offers due dates. */
export const DUE_TRIGGER = "!";

/** "!" opens the menu in a check list item alone, at its start or after a space: an exclamation stays one elsewhere. */
export const dueMenuOpens: NonNullable<SuggestionMenuOptions["shouldOpen"]> = (tr) => {
  const { $from } = tr.selection;
  if ($from.parent.type.name !== "checkListItem") return false;
  const before = $from.parent.textBetween(Math.max(0, $from.parentOffset - 1), $from.parentOffset, undefined, "\ufffc");
  return before === "" || /\s/.test(before);
};

/**
 * The due dates "!" offers: today, tomorrow and in a week, and a date typed after it, as "2026-12-24" or "24.12." /
 * "24.12.2026", each with a time if one is typed too ("14:00", "9:30"): "!14:00" is today at 14:00, "!29.1. 14:00" the
 * next 29 January at 14:00. Picking one puts it into the text; the block becomes a task if it isn't one. "Other date…"
 * puts in the date typed, else today, and opens its picker (DuePicker), as a click on it would.
 */
export function dueMenuItems(editor: Schema["BlockNoteEditor"], query: string): DefaultReactSuggestionItem[] {
  const now = new Date();
  const today = dayString(now);
  const { day: typed, time, words } = parseDueQuery(query, now);
  const options = [
    ...(typed ? [{ title: "", date: typed }] : []),
    { title: t("due.today"), date: today },
    { title: t("due.tomorrow"), date: addDays(today, 1) },
    { title: t("due.nextWeek"), date: addDays(today, 7) },
  ].map(({ title, date }) => {
    const due = compose(date, time);
    return { title: title === "" || time !== null ? formatDue(due, now, language) : title, name: title, due, date };
  });
  const needle = words.toLocaleLowerCase();
  // A date or time on its way ("24", "24.1", "14:") keeps the menu open: BlockNote closes one that finds nothing.
  const typing = /^[\d.:\s-]*$/.test(query.trim());
  const day = new Intl.DateTimeFormat(language, { weekday: "short", day: "numeric", month: "short" });
  const other = t("due.other");
  return [
    ...options
      .filter((option, index) => (typed && index === 0) || typing || option.name.toLocaleLowerCase().includes(needle))
      .map(({ title, due, date }) => ({
        title,
        subtext: day.format(parseDay(date)),
        icon: <IconCalendarDue size={18} />,
        onItemClick: () => insertDue(editor, due),
      })),
    ...(typing || other.toLocaleLowerCase().includes(needle)
      ? [
          {
            title: other,
            icon: <IconCalendarEvent size={18} />,
            onItemClick: () => {
              const due = compose(typed ?? today, time);
              insertDue(editor, due);
              editInsertedDue(editor, due);
            },
          },
        ]
      : []),
  ];
}

/** Puts a due date at the cursor, and makes its block a task. */
export function insertDue(editor: Schema["BlockNoteEditor"], date: string): void {
  const block = editor.getTextCursorPosition().block;
  if (block.type !== "checkListItem") {
    editor.updateBlock(block, { type: "checkListItem" });
    editor.setTextCursorPosition(block.id, "end");
  }
  editor.insertInlineContent([{ type: "dueDate", props: { date } }, " "]);
}

/**
 * What's typed after "!": a day, as "2026-12-24", "24.12." or "24.12.2026" (without a year, the next such day), a time
 * as "14:00" or "9:30", and the other words, which pick among today, tomorrow and in a week. Null for what isn't there.
 */
export function parseDueQuery(query: string, now: Date): { day: string | null; time: string | null; words: string } {
  let day: string | null = null;
  let time: string | null = null;
  const words: string[] = [];
  for (const word of query.trim().split(/\s+/).filter(Boolean)) {
    const clock = /^(\d{1,2}):(\d{2})$/.exec(word);
    if (time === null && clock && Number(clock[1]) < 24 && Number(clock[2]) < 60) {
      time = `${clock[1]!.padStart(2, "0")}:${clock[2]}`;
      continue;
    }
    const typed: string | null = day === null ? typedDay(word, now) : null;
    if (typed !== null) day = typed;
    else words.push(word);
  }
  return { day, time, words: words.join(" ") };
}

/** A day typed as "2026-12-24", "24.12." or "24.12.2026", or null. A day without a year is the next such day. */
function typedDay(text: string, now: Date): string | null {
  let year: number;
  let month: number;
  let day: number;
  let match = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(text);
  if (match) {
    [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  } else {
    match = /^(\d{1,2})\.(\d{1,2})\.(\d{4})?$/.exec(text);
    if (!match) return null;
    [day, month] = [Number(match[1]), Number(match[2])];
    year = match[3] ? Number(match[3]) : now.getFullYear();
  }
  const date = new Date(year, month - 1, day);
  if (date.getMonth() !== month - 1 || date.getDate() !== day) return null;
  if (!match[3] && text.includes(".") && dayString(date) < dayString(now)) date.setFullYear(year + 1);
  return dayString(date);
}
