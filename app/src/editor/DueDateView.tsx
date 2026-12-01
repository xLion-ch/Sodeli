import { IconCalendarDue } from "@tabler/icons-react";
import { language } from "../i18n";
import { DUE, dueState, formatDue } from "../store/due";
import { chipOf, dueContext } from "./dueDates";

const COLORS = {
  overdue: "var(--mantine-color-red-text)",
  today: "var(--mantine-color-orange-text)",
  later: "var(--mantine-color-dimmed)",
};

/**
 * A due date in a task's text (DueDate.tsx). Plain elements, not Mantine's: BlockNote renders inline content outside
 * the MantineProvider. A checked task's date is dimmed whatever it is (look.css).
 */
export function DueDateView({ date, editor }: { date: string; editor: { isEditable: boolean } }) {
  const valid = DUE.test(date);
  const now = new Date();
  const state = valid ? dueState(date, now) : "later";
  return (
    <span
      contentEditable={false}
      data-due={date}
      data-due-state={state}
      role="button"
      tabIndex={-1}
      onClick={(event) => {
        const chip = chipOf(event.currentTarget, date);
        if (editor.isEditable && chip) dueContext(editor)?.edit(chip);
      }}
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 3,
        padding: "0 6px",
        borderRadius: "var(--mantine-radius-xl)",
        background: "var(--mantine-color-default-hover)",
        color: COLORS[state],
        fontSize: "0.85em",
        whiteSpace: "nowrap",
        cursor: editor.isEditable ? "pointer" : "default",
        verticalAlign: "0.05em",
      }}
    >
      <IconCalendarDue size="1em" stroke={1.75} />
      {valid ? formatDue(date, now, language) : "?"}
    </span>
  );
}
