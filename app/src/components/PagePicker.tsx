import { Group, Modal, Stack, Text, UnstyledButton } from "@mantine/core";
import { IconFolderUp } from "@tabler/icons-react";
import { useEffect, useRef, useState } from "react";
import { t } from "../i18n";
import { listPages, type PageNode, pageTree, withoutRows } from "../store/pages";
import { listSpaces } from "../store/spaces";
import { useLocalQuery } from "../store/useStore";
import { PageIcon } from "./PageIcon";
import { pageTitle } from "./pageTitle";
import { SearchInput } from "./SearchInput";
import { spaceLabel } from "./spaceName";

/** A place a page can go: inside a page, or at the top of a space. */
export interface PickedPlace {
  space: string;
  /** The page it goes inside, or null for the top of the space. */
  parent: string | null;
}

interface Choice extends PickedPlace {
  label: string;
  icon: string | null;
  depth: number;
}

/**
 * A dialog that asks where a page goes: the top of a space, or inside one of its pages, as the sidebar's tree shows
 * them, narrowed by the words typed. Not into a database, whose subpages are its rows, nor into the pages `exclude`
 * leaves out, with what's below them. Arrows choose, Enter picks.
 */
export function PagePicker({
  opened,
  title,
  spaces,
  exclude,
  onPick,
  onClose,
}: {
  opened: boolean;
  title: string;
  /** The spaces whose pages it offers. */
  spaces: string[];
  exclude?: (space: string, page: string) => boolean;
  onPick: (place: PickedPlace) => void;
  onClose: () => void;
}) {
  return (
    <Modal opened={opened} onClose={onClose} title={title} size="lg" padding="md">
      {opened && (
        <PickerList
          spaces={spaces}
          exclude={exclude}
          onPick={(place) => {
            onClose();
            onPick(place);
          }}
        />
      )}
    </Modal>
  );
}

function PickerList({
  spaces,
  exclude,
  onPick,
}: {
  spaces: string[];
  exclude?: (space: string, page: string) => boolean;
  onPick: (place: PickedPlace) => void;
}) {
  const key = spaces.join(",");
  const data = useLocalQuery(
    async (store) => {
      const all = await listSpaces(store);
      return Promise.all(
        key
          .split(",")
          .filter(Boolean)
          .map(async (id) => {
            const space = all.find((candidate) => candidate.id === id);
            return { id, name: space ? spaceLabel(space) : "", pages: await listPages(store, id) };
          }),
      );
    },
    [key],
  );
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);

  const choices: Choice[] = [];
  for (const space of data ?? []) {
    choices.push({
      space: space.id,
      parent: null,
      label: data!.length > 1 ? space.name : t("pagePicker.topLevel"),
      icon: null,
      depth: 0,
    });
    const visit = (nodes: PageNode[], depth: number) => {
      for (const node of nodes) {
        if (node.kind === "database" || exclude?.(space.id, node.id)) continue;
        const label = pageTitle(node);
        const lower = label.toLowerCase();
        if (words.every((word) => lower.includes(word))) {
          choices.push({ space: space.id, parent: node.id, label, icon: node.icon, depth: words.length ? 1 : depth });
        }
        visit(node.children, depth + 1);
      }
    };
    visit(withoutRows(pageTree(space.pages)), 1);
  }
  const current = Math.min(selected, choices.length - 1);
  useEffect(() => {
    list.current?.querySelector("[aria-selected='true']")?.scrollIntoView({ block: "nearest" });
  }, [current]);

  return (
    <Stack gap="xs">
      <SearchInput
        data-autofocus
        aria-label={t("pagePicker.search")}
        placeholder={t("pagePicker.search")}
        value={query}
        onClear={() => {
          setQuery("");
          setSelected(0);
        }}
        onChange={(event) => {
          setQuery(event.currentTarget.value);
          setSelected(0);
        }}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown") setSelected(Math.min(current + 1, choices.length - 1));
          else if (event.key === "ArrowUp") setSelected(Math.max(current - 1, 0));
          else if (event.key === "Enter" && choices[current]) onPick(choices[current]);
          else return;
          event.preventDefault();
        }}
      />
      <Stack
        ref={list}
        gap={2}
        mah="60dvh"
        style={{ overflowY: "auto" }}
        role="listbox"
        aria-label={t("pagePicker.places")}
      >
        {choices.map((choice, index) => (
          <UnstyledButton
            key={`${choice.space}/${choice.parent ?? ""}`}
            role="option"
            aria-selected={index === current}
            onClick={() => onPick(choice)}
            onMouseMove={() => setSelected(index)}
            py={8}
            pr="xs"
            pl={`calc(var(--mantine-spacing-xs) + ${choice.depth * 16}px)`}
            style={{
              borderRadius: "var(--mantine-radius-sm)",
              background: index === current ? "var(--mantine-color-default-hover)" : undefined,
            }}
          >
            <Group gap="xs" wrap="nowrap">
              {choice.parent === null ? (
                <IconFolderUp size={16} stroke={1.5} color="var(--mantine-color-dimmed)" />
              ) : (
                <PageIcon icon={choice.icon} />
              )}
              <Text size="sm" truncate fw={choice.parent === null ? 500 : undefined}>
                {choice.label}
              </Text>
            </Group>
          </UnstyledButton>
        ))}
        {choices.length === 0 && data && (
          <Text size="sm" c="dimmed" p="xs">
            {t("search.none")}
          </Text>
        )}
      </Stack>
    </Stack>
  );
}
