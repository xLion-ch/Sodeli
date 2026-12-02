import { ActionIcon, CloseButton, Group, Paper, Text } from "@mantine/core";
import { IconChevronDown, IconChevronUp } from "@tabler/icons-react";
import { useEffect, useRef, useState } from "react";
import { desktop } from "../desktop";
import { t } from "../i18n";
import { useShortcut } from "./useShortcut";
import { SearchInput } from "../components/SearchInput";

/**
 * Find in the page, in the desktop app (Edit › Find…, Mod+F), through Chromium's findInPage (electron/find.ts): Enter
 * shows the next match, Shift+Enter the previous, Escape closes it. Browsers have their own.
 */
export function FindBar() {
  const [opened, setOpened] = useState(false);
  const [text, setText] = useState("");
  const [result, setResult] = useState<{ active: number; matches: number } | null>(null);
  const input = useRef<HTMLInputElement>(null);

  useShortcut(
    "find",
    () => {
      setOpened(true);
      // Again while it's open: the text, to type anew.
      requestAnimationFrame(() => input.current?.select());
    },
    desktop !== undefined,
  );

  // Chromium moves the focus to the match: back into the field, so that typing goes on.
  useEffect(
    () =>
      desktop?.find.onResult((found) => {
        setResult(found);
        input.current?.focus();
      }),
    [],
  );

  if (!desktop || !opened) return null;
  const finder = desktop.find;

  const find = (value: string, options: { forward: boolean; start: boolean }) => {
    if (value === "") setResult(null);
    void finder.find(value, options);
  };
  const close = () => {
    setOpened(false);
    setText("");
    setResult(null);
    void finder.stop();
  };

  return (
    <Paper
      shadow="md"
      withBorder
      p={6}
      pos="fixed"
      top="calc(var(--app-shell-header-offset, 0px) + 8px)"
      right={16}
      style={{ zIndex: 200 }}
      data-find-bar
    >
      <Group gap={4} wrap="nowrap">
        <SearchInput
          ref={input}
          size="xs"
          w={220}
          autoFocus
          value={text}
          onClear={() => {
            setText("");
            find("", { forward: true, start: true });
          }}
          placeholder={t("find.label")}
          aria-label={t("find.label")}
          onChange={(event) => {
            setText(event.currentTarget.value);
            find(event.currentTarget.value, { forward: true, start: true });
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.nativeEvent.isComposing) {
              event.preventDefault();
              if (text !== "") find(text, { forward: !event.shiftKey, start: false });
            } else if (event.key === "Escape") {
              event.preventDefault();
              close();
            }
          }}
        />
        <Text size="xs" c="dimmed" w={80} ta="center" aria-live="polite">
          {text === "" || result === null
            ? ""
            : result.matches === 0
              ? t("find.none")
              : t("find.count", { active: String(result.active), matches: String(result.matches) })}
        </Text>
        <ActionIcon
          variant="subtle"
          color="gray"
          size="sm"
          aria-label={t("find.previous")}
          disabled={!result?.matches}
          onClick={() => find(text, { forward: false, start: false })}
        >
          <IconChevronUp size={14} />
        </ActionIcon>
        <ActionIcon
          variant="subtle"
          color="gray"
          size="sm"
          aria-label={t("find.next")}
          disabled={!result?.matches}
          onClick={() => find(text, { forward: true, start: false })}
        >
          <IconChevronDown size={14} />
        </ActionIcon>
        <CloseButton size="sm" aria-label={t("find.close")} onClick={close} />
      </Group>
    </Paper>
  );
}
