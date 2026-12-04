import { ActionIcon, Box, CloseButton, Group, Paper, Text } from "@mantine/core";
import { IconChevronDown, IconChevronUp } from "@tabler/icons-react";
import { useEffect, useRef, useState } from "react";
import { desktop } from "../desktop";
import { t } from "../i18n";
import { useShortcut } from "./useShortcut";
import { SearchInput } from "../components/SearchInput";
import { FIND_MAX, findRanges, firstInSight, highlight, markPositions, reveal } from "./findInPage";
import "./find.css";

interface Found {
  ranges: Range[];
  /** The match shown, an index into ranges. */
  active: number;
  /** Where each is down the page, for the marks by the scroll bar. */
  marks: number[];
}

const NONE: Found = { ranges: [], active: 0, marks: [] };

/** The page's content, which is searched: not the sidebar, the tabs or the find bar. */
const content = () => document.querySelector("main");

/** The bottom of the header, which covers the page's top. */
const headerBottom = () => document.querySelector("header")?.getBoundingClientRect().bottom ?? 0;

/**
 * Find in the page, in the desktop app (Edit › Find…, Mod+F), done by the page (findInPage.ts): every match
 * highlighted, the one shown stronger, and marked by the scroll bar; the focus stays in the field. Enter shows the next
 * match, Shift+Enter the previous, Escape closes it. Browsers have their own.
 */
export function FindBar() {
  const [opened, setOpened] = useState(false);
  const [text, setText] = useState("");
  const [found, setFound] = useState<Found>(NONE);
  const input = useRef<HTMLInputElement>(null);

  useShortcut(
    "find",
    () => {
      // Again while it's open: the text, to type anew. As it opens, the field takes the focus by itself: selected a
      // frame later, what was typed by then would be typed over.
      if (input.current) input.current.select();
      else setOpened(true);
    },
    desktop !== undefined,
  );

  useEffect(() => highlight(found.ranges, found.active), [found]);
  useEffect(() => () => highlight([], 0), []);

  // The page changing while it's open (typed in, scrolled into more, another page shown): its matches again, the one
  // shown kept where it was, without scrolling. The highlights change no element, so they don't count.
  useEffect(() => {
    const root = content();
    if (!opened || text.trim() === "" || !root) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const refresh = () =>
      setFound((before) => {
        const ranges = findRanges(root, text);
        const was = before.ranges[before.active];
        let active = was ? ranges.findIndex((range) => range.compareBoundaryPoints(Range.START_TO_START, was) >= 0) : 0;
        if (active === -1) active = Math.max(0, ranges.length - 1);
        return { ranges, active, marks: markPositions(ranges) };
      });
    const later = () => {
      clearTimeout(timer);
      timer = setTimeout(refresh, 200);
    };
    const observer = new MutationObserver(later);
    observer.observe(root, { subtree: true, childList: true, characterData: true, attributes: true });
    window.addEventListener("resize", later);
    return () => {
      clearTimeout(timer);
      observer.disconnect();
      window.removeEventListener("resize", later);
    };
  }, [opened, text]);

  if (!desktop || !opened) return null;

  // A new text: its matches, from the first in sight on.
  const search = (value: string) => {
    setText(value);
    const root = content();
    const ranges = root ? findRanges(root, value.slice(0, FIND_MAX)) : [];
    const top = headerBottom();
    const active = firstInSight(ranges, top);
    if (ranges[active]) reveal(ranges[active], top);
    setFound({ ranges, active, marks: markPositions(ranges) });
  };
  const step = (forward: boolean) => {
    const count = found.ranges.length;
    if (count === 0) return;
    const active = (found.active + (forward ? 1 : count - 1)) % count;
    reveal(found.ranges[active]!, headerBottom());
    setFound({ ...found, active });
  };
  const close = () => {
    setOpened(false);
    setText("");
    setFound(NONE);
  };

  return (
    <>
      <Box
        pos="fixed"
        top={0}
        right={0}
        bottom={0}
        w={10}
        style={{ zIndex: 200, pointerEvents: "none" }}
        aria-hidden
        data-find-marks
      >
        {found.marks.map((position, index) => (
          <Box
            key={index}
            pos="absolute"
            right={0}
            w={10}
            h={3}
            bg={index === found.active ? "orange.6" : "yellow.5"}
            style={{ top: `calc(${position * 100}% - 1px)`, zIndex: index === found.active ? 1 : 0 }}
            data-active={index === found.active || undefined}
          />
        ))}
      </Box>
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
            maxLength={FIND_MAX}
            onClear={() => search("")}
            placeholder={t("find.label")}
            aria-label={t("find.label")}
            onChange={(event) => search(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.nativeEvent.isComposing) {
                event.preventDefault();
                step(!event.shiftKey);
              } else if (event.key === "Escape") {
                event.preventDefault();
                close();
              }
            }}
          />
          <Text size="xs" c="dimmed" w={80} ta="center" aria-live="polite">
            {text.trim() === ""
              ? ""
              : found.ranges.length === 0
                ? t("find.none")
                : t("find.count", { active: String(found.active + 1), matches: String(found.ranges.length) })}
          </Text>
          <ActionIcon
            variant="subtle"
            color="gray"
            size="sm"
            aria-label={t("find.previous")}
            disabled={found.ranges.length === 0}
            onClick={() => step(false)}
          >
            <IconChevronUp size={14} />
          </ActionIcon>
          <ActionIcon
            variant="subtle"
            color="gray"
            size="sm"
            aria-label={t("find.next")}
            disabled={found.ranges.length === 0}
            onClick={() => step(true)}
          >
            <IconChevronDown size={14} />
          </ActionIcon>
          <CloseButton size="sm" aria-label={t("find.close")} onClick={close} />
        </Group>
      </Paper>
    </>
  );
}
