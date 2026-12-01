import { createReactBlockSpec } from "@blocknote/react";
import { MathBlockView } from "./MathBlockView";

/**
 * A LaTeX formula as a block of its own, centred and in display style (math.ts). A click, or the cursor arriving on it,
 * shows its source above it to change it; a click elsewhere, Escape, or an arrow out of it hides it again. A new one
 * opens with its source. Plain elements with the
 * theme's variables, not Mantine's: BlockNote renders blocks outside the MantineProvider.
 */
export const createMathBlock = createReactBlockSpec(
  { type: "math", propSchema: { latex: { default: "" } }, content: "none" },
  {
    render: ({ block, editor }) => (
      <MathBlockView
        latex={block.props.latex}
        editable={editor.isEditable}
        onChange={(latex) => editor.updateBlock(block, { props: { latex } })}
        onLeave={(to) => {
          editor.focus();
          const next = to === "above" ? editor.getPrevBlock(block) : to === "below" ? editor.getNextBlock(block) : null;
          if (next) editor.setTextCursorPosition(next, to === "above" ? "end" : "start");
          else editor.setTextCursorPosition(block);
        }}
      />
    ),
  },
);
