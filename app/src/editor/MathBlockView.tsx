import { useEffect, useRef, useState } from "react";
import { t } from "../i18n";
import { MATH_BLOCK_EDIT, mathMarkup } from "./math";

/** A formula block (MathBlock.tsx): its source while it's changed, and the formula. */
export function MathBlockView({
  latex,
  editable,
  onChange,
  onLeave,
}: {
  latex: string;
  editable: boolean;
  onChange: (latex: string) => void;
  /** Back into the text, by the keyboard: above (↑ at the source's start), below (↓ at its end), or onto the block. */
  onLeave: (to: "above" | "below" | "block") => void;
}) {
  const [editing, setEditing] = useState(editable && latex === "");
  const empty = latex.trim() === "";
  // The cursor arrived on the block (math.ts's mathArrowKeys): its source opens.
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = root.current;
    if (!element || !editable) return;
    const edit = () => setEditing(true);
    element.addEventListener(MATH_BLOCK_EDIT, edit);
    return () => element.removeEventListener(MATH_BLOCK_EDIT, edit);
  }, [editable]);
  const leave = (to: "above" | "below" | "block") => {
    setEditing(false);
    onLeave(to);
  };
  return (
    <div ref={root} data-math-block={latex} style={{ width: "100%", padding: "4px 0" }}>
      {editing && editable && (
        <textarea
          autoFocus
          aria-label={t("math.source")}
          placeholder="\int_0^1 x^2 \, dx = \frac{1}{3}"
          value={latex}
          rows={Math.min(8, Math.max(2, latex.split("\n").length))}
          onChange={(event) => onChange(event.currentTarget.value)}
          onBlur={() => setEditing(false)}
          onKeyDown={(event) => {
            const { selectionStart, selectionEnd, value } = event.currentTarget;
            const plain = !event.shiftKey && !event.altKey && !event.metaKey && !event.ctrlKey;
            if (event.key === "Escape") {
              event.preventDefault();
              leave("block");
            } else if (plain && selectionStart === selectionEnd) {
              if ((event.key === "ArrowUp" || event.key === "ArrowLeft") && selectionStart === 0) {
                event.preventDefault();
                leave("above");
              } else if ((event.key === "ArrowDown" || event.key === "ArrowRight") && selectionEnd === value.length) {
                event.preventDefault();
                leave("below");
              }
            }
          }}
          style={{
            width: "100%",
            boxSizing: "border-box",
            resize: "vertical",
            font: "inherit",
            fontFamily: "var(--mantine-font-family-monospace)",
            fontSize: "var(--mantine-font-size-sm)",
            padding: "6px 8px",
            marginBottom: 6,
            color: "var(--mantine-color-text)",
            background: "var(--mantine-color-default-hover)",
            border: "1px solid var(--mantine-color-default-border)",
            borderRadius: "var(--mantine-radius-sm)",
            outline: "none",
          }}
        />
      )}
      <div
        role={editable ? "button" : undefined}
        tabIndex={editable ? 0 : undefined}
        onClick={() => editable && setEditing(true)}
        onKeyDown={(event) => {
          if (editable && event.key === "Enter") setEditing(true);
        }}
        style={{
          textAlign: "center",
          cursor: editable ? "pointer" : "default",
          padding: "4px 0",
          borderRadius: "var(--mantine-radius-sm)",
          color: empty ? "var(--mantine-color-dimmed)" : undefined,
          fontStyle: empty ? "italic" : undefined,
        }}
      >
        {empty ? t("math.emptyBlock") : <span dangerouslySetInnerHTML={{ __html: mathMarkup(latex, true) }} />}
      </div>
    </div>
  );
}
