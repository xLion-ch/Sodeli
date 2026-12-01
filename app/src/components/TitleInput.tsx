import { Textarea } from "@mantine/core";
import { useState } from "react";
import { t } from "../i18n";
import { type Page, PAGE_TITLE_MAX, renamePage } from "../store/pages";
import { useStore } from "../store/useStore";

/**
 * The page's title, saved with every keystroke, and Enter moves on into the content. It takes in a title from another device or tab only while it isn't
 * being edited, so that typing never jumps.
 */
export function TitleInput({ page, readOnly, onEnter }: { page: Page; readOnly: boolean; onEnter: () => void }) {
  const store = useStore();
  const [value, setValue] = useState(page.title);
  const [focused, setFocused] = useState(false);
  const [stored, setStored] = useState(page.title);

  if (!focused && page.title !== stored) {
    setStored(page.title);
    setValue(page.title);
  }

  return (
    <Textarea
      variant="unstyled"
      flex={1}
      autosize
      minRows={1}
      value={value}
      readOnly={readOnly}
      maxLength={PAGE_TITLE_MAX}
      placeholder={t("pages.untitled")}
      aria-label={t("pages.title")}
      data-page-title
      autoFocus={page.title === "" && !readOnly}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      onChange={(event) => {
        // A title is one line.
        const title = event.currentTarget.value.replace(/\s*\n\s*/g, " ");
        setValue(title);
        setStored(title);
        void renamePage(store, page.space, page.id, title);
      }}
      onKeyDown={(event) => {
        // A title is one line: Enter moves on into the content.
        if (event.key === "Enter" && !event.nativeEvent.isComposing) {
          event.preventDefault();
          onEnter();
        }
      }}
      styles={{ input: { fontSize: "var(--mantine-h1-font-size)", fontWeight: 700, lineHeight: 1.25 } }}
    />
  );
}
