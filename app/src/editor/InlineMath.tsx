import { createReactInlineContentSpec } from "@blocknote/react";
import { t } from "../i18n";
import { mathChipOf, mathContext, mathMarkup } from "./math";

/**
 * A LaTeX formula in the text (math.ts), typed as `$…$` or from the slash menu's "Inline formula". A click opens its
 * source (MathEditor). Plain elements, not Mantine's: BlockNote renders inline content outside the MantineProvider.
 */
export const InlineMath = createReactInlineContentSpec(
  {
    type: "inlineMath",
    propSchema: { latex: { default: "" } },
    content: "none",
  },
  {
    render: ({ inlineContent, editor }) => {
      const latex = inlineContent.props.latex;
      return (
        <span
          contentEditable={false}
          data-inline-math={latex}
          role="button"
          tabIndex={-1}
          title={latex}
          onClick={(event) => {
            const chip = mathChipOf(event.currentTarget, latex);
            if (editor.isEditable && chip) mathContext(editor)?.edit(chip);
          }}
          style={{ cursor: editor.isEditable ? "pointer" : "default", padding: "0 1px" }}
        >
          {latex.trim() === "" ? (
            <span style={{ color: "var(--mantine-color-dimmed)", fontStyle: "italic" }}>{t("math.empty")}</span>
          ) : (
            <span dangerouslySetInnerHTML={{ __html: mathMarkup(latex, false) }} />
          )}
        </span>
      );
    },
  },
);
