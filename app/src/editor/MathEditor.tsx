import { Box, Button, Group, Popover, Stack, Textarea } from "@mantine/core";
import { useState } from "react";
import { t } from "../i18n";
import { type MathChip, mathMarkup } from "./math";

/**
 * An inline formula's source, below it, with how it looks: Enter or a click elsewhere keeps it, empty removes it. ← at
 * its start or → at its end keeps it and goes back into the text on that side.
 */
export function MathEditor({
  chip,
  onSet,
  onClose,
}: {
  chip: MathChip;
  onSet: (latex: string | null) => void;
  /** Closed: whether the formula is gone, and the side an arrow left it by, if one did. */
  onClose: (removed: boolean, exit: "before" | "after" | null) => void;
}) {
  const [latex, setLatex] = useState(chip.latex);
  const done = (exit: "before" | "after" | null = null) => {
    const kept = latex.trim() === "" ? null : latex.trim();
    onSet(kept);
    onClose(kept === null, exit);
  };
  const rect = chip.anchor.getBoundingClientRect();
  return (
    <Popover opened onChange={(opened) => !opened && done()} position="bottom-start" shadow="md" trapFocus>
      <Popover.Target>
        <div
          style={{
            position: "fixed",
            left: rect.left,
            top: rect.top,
            width: rect.width,
            height: rect.height,
            pointerEvents: "none",
          }}
        />
      </Popover.Target>
      <Popover.Dropdown data-math-editor w={320}>
        <Stack gap="xs">
          <Textarea
            autosize
            minRows={1}
            maxRows={6}
            data-autofocus
            aria-label={t("math.source")}
            placeholder="e^{i\pi} + 1 = 0"
            value={latex}
            onChange={(event) => setLatex(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault();
                done();
              }
              const { selectionStart, selectionEnd, value } = event.currentTarget;
              const plain = !event.shiftKey && !event.altKey && !event.metaKey && !event.ctrlKey;
              if (plain && selectionStart === selectionEnd) {
                if (event.key === "ArrowLeft" && selectionStart === 0) {
                  event.preventDefault();
                  done("before");
                } else if (event.key === "ArrowRight" && selectionEnd === value.length) {
                  event.preventDefault();
                  done("after");
                }
              }
            }}
            styles={{ input: { fontFamily: "var(--mantine-font-family-monospace)" } }}
          />
          {latex.trim() !== "" && <Box ta="center" dangerouslySetInnerHTML={{ __html: mathMarkup(latex, true) }} />}
          <Group justify="space-between">
            <Button
              variant="subtle"
              color="gray"
              size="xs"
              onClick={() => {
                onSet(null);
                onClose(true, null);
              }}
            >
              {t("math.remove")}
            </Button>
            <Button size="xs" onClick={() => done()}>
              {t("common.done")}
            </Button>
          </Group>
        </Stack>
      </Popover.Dropdown>
    </Popover>
  );
}
