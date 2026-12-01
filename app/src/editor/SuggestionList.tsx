import type { DefaultReactSuggestionItem, SuggestionMenuProps } from "@blocknote/react";
import { Kbd, Loader, NavLink, Paper, Text } from "@mantine/core";
import { Fragment, useEffect, useRef } from "react";

/**
 * The editor's suggestion menus ("/", "@", "[[" and "!"), in Mantine's components rather than BlockNote's: one line
 * per item, its icon, its name and its keys, grouped under their groups' names. The item's description is its
 * tooltip. Mantine works here, unlike inside blocks: BlockNote renders its menus within the app's MantineProvider.
 * Like BlockNote's own, it keeps the focus in the editor, which picks the item with the arrow keys and Enter.
 */
export function SuggestionList({
  items,
  loadingState,
  selectedIndex,
  onItemClick,
}: SuggestionMenuProps<DefaultReactSuggestionItem>) {
  const selected = useRef<HTMLDivElement>(null);
  useEffect(() => {
    selected.current?.scrollIntoView({ block: "nearest" });
  }, [selectedIndex]);
  const loading = loadingState !== "loaded";
  if (items.length === 0 && !loading) return null;

  return (
    <Paper
      id="bn-suggestion-menu"
      className="bn-suggestion-menu"
      role="listbox"
      shadow="md"
      withBorder
      radius="md"
      p={4}
      w={260}
      style={{ overflowY: "auto" }}
    >
      {items.map((item, index) => {
        const header = item.group !== undefined && item.group !== items[index - 1]?.group;
        const active = index === selectedIndex;
        return (
          <Fragment key={`${item.title}:${index}`}>
            {header && (
              <Text size="xs" c="dimmed" fw={500} px={8} pt={index === 0 ? 4 : 8} pb={2}>
                {item.group}
              </Text>
            )}
            <NavLink
              component="div"
              ref={active ? selected : undefined}
              id={`bn-suggestion-menu-item-${index}`}
              role="option"
              aria-selected={active || undefined}
              active={active}
              variant="light"
              label={item.title}
              title={item.subtext}
              leftSection={item.icon}
              rightSection={item.badge ? <Kbd size="xs">{item.badge}</Kbd> : undefined}
              py={5}
              px={8}
              style={{ borderRadius: "var(--mantine-radius-sm)", cursor: "pointer" }}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => onItemClick?.(item)}
            />
          </Fragment>
        );
      })}
      {loading && <Loader size="xs" type="dots" mx="auto" my={4} display="block" />}
    </Paper>
  );
}
