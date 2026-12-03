import {
  ActionIcon,
  Box,
  Drawer,
  Group,
  Paper,
  ScrollArea,
  Select,
  Text,
  Tooltip,
  UnstyledButton,
} from "@mantine/core";
import { IconPin, IconPinnedOff } from "@tabler/icons-react";
import { useEffect, useRef, useState } from "react";
import { headingsOf, TOC_MAX_DEPTH, type TocHeading } from "../editor/toc";
import { t } from "../i18n";
import { loadBlocks, toDocument } from "../store/blocks";
import { useLocalQuery } from "../store/useStore";
import { type Outline, PANEL_WIDTH, scrollToHeading, useCurrentHeading } from "./outline";

/**
 * A page's outline: its headings, as many layers as chosen, the one the reader is at marked. Beside the page it's a
 * thin rail of marks at the window's right edge, one per heading, which opens into the list while the pointer is over
 * it, or a click on it; a pin keeps the list open, for every page, on this device. Where there's no room beside the
 * page it opens as a drawer instead, from the page's button or Mod+Shift+O. Choosing a heading scrolls to it.
 */
export function PageOutline({
  space,
  page,
  outline,
  wide,
}: {
  space: string;
  page: string;
  outline: Outline;
  wide: boolean;
}) {
  const all = useLocalQuery(
    async (store) => headingsOf(toDocument(await loadBlocks(store, space, page)), TOC_MAX_DEPTH),
    [space, page],
  );
  const headings = (all ?? []).filter((heading) => heading.depth < outline.depth);
  const current = useCurrentHeading(headings.map((heading) => heading.id));
  const [hovered, setHovered] = useState(false);
  const leave = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(leave.current), []);

  if (!all) return null;
  const list = (onPick?: () => void) => (
    <OutlineList
      headings={headings}
      current={current}
      onPick={(id) => {
        scrollToHeading(id);
        onPick?.();
      }}
    />
  );
  const depth = (
    <Select
      size="xs"
      w={72}
      aria-label={t("outline.depth")}
      data={Array.from({ length: TOC_MAX_DEPTH }, (_, index) => String(index + 1))}
      value={String(outline.depth)}
      allowDeselect={false}
      comboboxProps={{ withinPortal: false }}
      onChange={(value) => value && outline.setDepth(Number(value))}
    />
  );

  if (!wide) {
    return (
      <Drawer
        opened={outline.drawer}
        onClose={outline.closeDrawer}
        position="right"
        size={PANEL_WIDTH + 40}
        title={t("outline.title")}
        data-outline-drawer
      >
        <Group gap="xs" mb="sm" wrap="nowrap">
          <Text size="xs" c="dimmed">
            {t("outline.depth")}
          </Text>
          {depth}
        </Group>
        {list(outline.closeDrawer)}
      </Drawer>
    );
  }

  const open = outline.pinned || hovered;
  return (
    <Box
      data-outline
      data-open={open || undefined}
      onMouseEnter={() => {
        clearTimeout(leave.current);
        setHovered(true);
      }}
      onMouseLeave={() => {
        clearTimeout(leave.current);
        leave.current = setTimeout(() => setHovered(false), 250);
      }}
      style={{
        position: "fixed",
        right: 12,
        top: "calc(var(--app-shell-header-offset, 0rem) + 5rem)",
        zIndex: 150,
      }}
    >
      {open ? (
        <Paper shadow={outline.pinned ? undefined : "md"} withBorder radius="md" p="xs" w={PANEL_WIDTH}>
          <Group justify="space-between" gap="xs" wrap="nowrap" mb={6}>
            <Text size="xs" fw={600} c="dimmed" pl={4}>
              {t("outline.title")}
            </Text>
            <Group gap={4} wrap="nowrap">
              {depth}
              <Tooltip label={outline.pinned ? t("outline.unpin") : t("outline.pin")} withArrow>
                <ActionIcon
                  variant={outline.pinned ? "light" : "subtle"}
                  color={outline.pinned ? undefined : "gray"}
                  size="sm"
                  aria-label={outline.pinned ? t("outline.unpin") : t("outline.pin")}
                  aria-pressed={outline.pinned}
                  onClick={() => {
                    outline.setPinned(!outline.pinned);
                    setHovered(false);
                  }}
                >
                  {outline.pinned ? <IconPinnedOff size={14} /> : <IconPin size={14} />}
                </ActionIcon>
              </Tooltip>
            </Group>
          </Group>
          <ScrollArea.Autosize mah="60vh" type="auto" offsetScrollbars>
            {list()}
          </ScrollArea.Autosize>
        </Paper>
      ) : (
        <OutlineRail headings={headings} current={current} onOpen={() => setHovered(true)} />
      )}
    </Box>
  );
}

/** The outline folded away: a mark per heading, shorter the deeper it is, the current one in the primary colour. */
function OutlineRail({
  headings,
  current,
  onOpen,
}: {
  headings: TocHeading[];
  current: string | null;
  onOpen: () => void;
}) {
  return (
    <UnstyledButton
      aria-label={t("outline.title")}
      onClick={onOpen}
      onFocus={onOpen}
      data-outline-rail
      style={{
        display: "flex",
        flexDirection: "column",
        alignItems: "flex-end",
        gap: 7,
        padding: "8px 4px",
        maxHeight: "60vh",
        overflow: "hidden",
        borderRadius: "var(--mantine-radius-sm)",
      }}
    >
      {headings.length === 0 ? (
        <Box w={16} h={2} style={{ borderRadius: 1, background: "var(--mantine-color-default-border)" }} />
      ) : (
        headings.map((heading) => (
          <Box
            key={heading.id}
            data-current={heading.id === current || undefined}
            h={2}
            w={Math.max(6, 20 - heading.depth * 4)}
            style={{
              flexShrink: 0,
              borderRadius: 1,
              background:
                heading.id === current ? "var(--mantine-primary-color-filled)" : "var(--mantine-color-dimmed)",
              opacity: heading.id === current ? 1 : 0.5,
            }}
          />
        ))
      )}
    </UnstyledButton>
  );
}

function OutlineList({
  headings,
  current,
  onPick,
}: {
  headings: TocHeading[];
  current: string | null;
  onPick: (id: string) => void;
}) {
  if (headings.length === 0) {
    return (
      <Text size="sm" c="dimmed" px={4}>
        {t("editor.tocEmpty")}
      </Text>
    );
  }
  return (
    <Box component="nav" aria-label={t("outline.title")}>
      {headings.map((heading) => {
        const active = heading.id === current;
        return (
          <UnstyledButton
            key={heading.id}
            display="block"
            w="100%"
            py={3}
            pr={4}
            aria-current={active ? "location" : undefined}
            onClick={() => onPick(heading.id)}
            style={{
              paddingLeft: `calc(${heading.depth} * var(--mantine-spacing-sm) + 8px)`,
              borderLeft: `2px solid ${active ? "var(--mantine-primary-color-filled)" : "transparent"}`,
              borderRadius: 0,
            }}
          >
            <Text
              size="sm"
              truncate
              fw={active ? 500 : undefined}
              c={active ? "var(--mantine-primary-color-light-color)" : heading.depth > 0 ? "dimmed" : undefined}
            >
              {heading.text}
            </Text>
          </UnstyledButton>
        );
      })}
    </Box>
  );
}
