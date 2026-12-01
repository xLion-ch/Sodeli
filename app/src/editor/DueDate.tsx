import { createReactInlineContentSpec } from "@blocknote/react";
import { DueDateView } from "./DueDateView";

/**
 * A task's due date, a chip in its text (store/due.ts): the day, with a time if it has one, said as near days are
 * ("Tomorrow, 14:30"), red once it's past. A click changes or removes it (DuePicker). Typing "!" in a check list item
 * offers dates (dueMenu.tsx); the slash menu's "Due date" does so anywhere, and makes the block a task.
 */
export const DueDate = createReactInlineContentSpec(
  {
    type: "dueDate",
    propSchema: { date: { default: "" } },
    content: "none",
  },
  {
    render: ({ inlineContent, editor }) => <DueDateView date={inlineContent.props.date} editor={editor} />,
  },
);
