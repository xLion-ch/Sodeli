import type { DateValue } from "../store/databases";
import { addDays, compose, dayOf, dayString, daysBetween, daysOf, hasTime, instant } from "./dates";

/**
 * A week's calendar as an hour grid: rows with a time on one day as blocks at their times, all others (days, and times
 * over more than a day) as bars in lanes above it. Times are minutes from a day's local midnight.
 */

export const DAY_MINUTES = 24 * 60;
/** How long a time without an end shows, in minutes. */
export const DEFAULT_LENGTH = 60;
/** The shortest a block is drawn and laid out, in minutes, so that its title fits. */
export const SHORTEST = 30;
/** What dragging snaps to, in minutes. */
export const SNAP = 15;

const pad = (n: number) => String(n).padStart(2, "0");

/** Minutes snapped to the nearest SNAP. */
export function snap(minutes: number): number {
  return Math.round(minutes / SNAP) * SNAP;
}

/** Minutes as "HH:mm", 1440 as "24:00". */
export function clock(minutes: number): string {
  return `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;
}

/** A local time on a day, as a date property stores it; 24:00 is the next day's midnight. */
export function at(day: string, minutes: number): string {
  const days = Math.floor(minutes / DAY_MINUTES);
  const rest = minutes - days * DAY_MINUTES;
  return compose(addDays(day, days), clock(rest));
}

/** The minutes from a day's local midnight to a value with a time, on that day or later. */
function minutesFrom(day: string, value: string): number {
  const date = new Date(value);
  return daysBetween(day, dayString(date)) * DAY_MINUTES + date.getHours() * 60 + date.getMinutes();
}

/**
 * Where a value goes on the hour grid: its day and its start and end, the end DEFAULT_LENGTH after the start when it
 * has none (or one before the start), at most midnight. Null for a day, or a time that ends after its day's midnight.
 */
export function timedOf(value: DateValue): { day: string; start: number; end: number; open: boolean } | null {
  if (!hasTime(value.start)) return null;
  const day = dayOf(value.start);
  const start = minutesFrom(day, value.start);
  if (value.end && instant(value.end) > instant(value.start)) {
    if (!hasTime(value.end)) return null;
    const end = minutesFrom(day, value.end);
    return end > DAY_MINUTES ? null : { day, start, end, open: false };
  }
  return { day, start, end: Math.min(start + DEFAULT_LENGTH, DAY_MINUTES), open: true };
}

/** A block's place among those it overlaps on its day: its column, of how many. */
export interface Placement {
  column: number;
  columns: number;
}

/**
 * Blocks side by side where they overlap, as few columns as fit: each in the first column free at its start, earlier
 * and longer ones first. Blocks that overlap, directly or through others, share a count of columns.
 */
export function layoutDay(blocks: { id: string; start: number; end: number }[]): Map<string, Placement> {
  const sorted = [...blocks].sort((a, b) => a.start - b.start || b.end - a.end);
  const placed = new Map<string, Placement>();
  let group: Placement[] = [];
  let ends: number[] = [];
  let groupEnd = -1;
  const close = () => {
    for (const placement of group) placement.columns = ends.length;
    group = [];
    ends = [];
  };
  for (const block of sorted) {
    const end = Math.max(block.end, block.start + SHORTEST);
    if (block.start >= groupEnd) close();
    let column = ends.findIndex((free) => free <= block.start);
    if (column === -1) column = ends.length;
    ends[column] = end;
    groupEnd = Math.max(groupEnd, end);
    const placement = { column, columns: 0 };
    group.push(placement);
    placed.set(block.id, placement);
  }
  close();
  return placed;
}

/** A bar above the hour grid: its lane, its first and last day in the week (0 to 6), and whether it goes on beyond. */
export interface Bar {
  id: string;
  lane: number;
  from: number;
  to: number;
  before: boolean;
  after: boolean;
}

/** Bars for the values that span the week's days, each in the first lane free over them, earlier and longer first. */
export function layoutBars(values: { id: string; value: DateValue }[], week: string[]): Bar[] {
  const first = week[0]!;
  const last = week[week.length - 1]!;
  const spans = values
    .map(({ id, value }) => ({ id, ...daysOf(value) }))
    .filter((span) => span.first <= last && span.last >= first)
    .sort((a, b) => a.first.localeCompare(b.first) || b.last.localeCompare(a.last));
  const lanes: number[] = [];
  return spans.map((span) => {
    const from = Math.max(0, daysBetween(first, span.first));
    const to = Math.min(week.length - 1, daysBetween(first, span.last));
    let lane = lanes.findIndex((end) => end < from);
    if (lane === -1) lane = lanes.length;
    lanes[lane] = to;
    return { id: span.id, lane, from, to, before: span.first < first, after: span.last > last };
  });
}

/** A value with a time moved to start at a time on a day, keeping its length (an end before the start as it is). */
export function moveTo(value: DateValue, day: string, start: number): DateValue {
  const moved = at(day, start);
  const length = value.end ? instant(value.end).getTime() - instant(value.start).getTime() : 0;
  if (!value.end || length <= 0) return { start: moved, end: value.end };
  const end = new Date(instant(moved).getTime() + length);
  return { start: moved, end: compose(dayString(end), clock(end.getHours() * 60 + end.getMinutes())) };
}
