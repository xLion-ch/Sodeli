import { describe, expect, it } from "vitest";
import { compose } from "../database/dates";
import { dueFromText, dueIn, dueState, dueToMarkdown, formatDue, remindAt, remindAtOf } from "./due";

const chip = (date: string) => ({ type: "dueDate", props: { date } });
const text = (value: string) => ({ type: "text", text: value, styles: {} });

describe("due dates", () => {
  it("finds a task's first valid due date", () => {
    expect(dueIn([text("Milk "), chip("nonsense"), chip("2026-12-05"), chip("2026-12-06")])).toBe("2026-12-05");
    expect(dueIn([text("Milk")])).toBeNull();
    expect(dueIn(undefined)).toBeNull();
  });

  it("reminds at the time, or at 9:00 on the day, while the task is open", () => {
    const at = compose("2026-12-05", "14:30");
    expect(remindAt(at)).toBe(new Date(2026, 11, 5, 14, 30).getTime());
    expect(remindAt("2026-12-05")).toBe(new Date(2026, 11, 5, 9).getTime());
    const block = { kind: "checkListItem", props: { checked: false }, content: [text("Milk "), chip("2026-12-05")] };
    expect(remindAtOf(block)).toBe(new Date(2026, 11, 5, 9).getTime());
    expect(remindAtOf({ ...block, props: { checked: true } })).toBeNull();
    expect(remindAtOf({ ...block, kind: "paragraph" })).toBeNull();
    expect(remindAtOf({ ...block, content: [text("Milk")] })).toBeNull();
  });

  it("tells overdue, today and later apart", () => {
    const now = new Date(2026, 11, 5, 12, 0);
    expect(dueState("2026-12-04", now)).toBe("overdue");
    expect(dueState("2026-12-05", now)).toBe("today");
    expect(dueState(compose("2026-12-05", "11:00"), now)).toBe("overdue");
    expect(dueState(compose("2026-12-05", "13:00"), now)).toBe("today");
    expect(dueState("2026-12-06", now)).toBe("later");
  });

  it("says when, near by words", () => {
    const now = new Date(2026, 11, 5, 12, 0);
    expect(formatDue("2026-12-05", now, "en")).toBe("Today");
    expect(formatDue(compose("2026-12-06", "14:30"), now, "en")).toBe("Tomorrow, 14:30");
    expect(formatDue("2026-12-04", now, "de")).toBe("Gestern");
    expect(formatDue("2026-12-08", now, "en")).toBe("Tue, Dec 8");
    expect(formatDue("2027-01-20", now, "en")).toBe("Jan 20, 2027");
  });

  it("writes and reads Markdown's due dates", () => {
    expect(dueToMarkdown("2026-12-05")).toBe("📅 2026-12-05");
    expect(dueToMarkdown(compose("2026-12-05", "14:30"))).toBe("📅 2026-12-05 14:30");
    expect(dueFromText("2026-12-05", "14:30")).toBe(compose("2026-12-05", "14:30"));
    expect(dueFromText("2026-12-05", undefined)).toBe("2026-12-05");
  });
});
