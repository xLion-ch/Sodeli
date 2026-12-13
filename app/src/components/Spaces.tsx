import { ActionIcon, Box, Button, Group, Menu, Modal, Stack, Text, TextInput, Tooltip } from "@mantine/core";
import { useForm } from "@mantine/form";
import {
  IconArrowDown,
  IconArrowUp,
  IconDoorExit,
  IconDots,
  IconIcons,
  IconPencil,
  IconPlus,
  IconStack2,
  IconUsers,
} from "@tabler/icons-react";
import { type DragEvent, useState } from "react";
import { t } from "../i18n";
import { createSpace, renameSpace, setSpaceIcon, type Space, SPACE_NAME_MAX } from "../store/spaces";
import { moveSpace } from "../store/spaceOrder";
import { useCurrentSpace } from "../store/useCurrentSpace";
import { useStore } from "../store/useStore";
import { IconPickerPanel } from "./IconPicker";
import { LeaveSpace } from "./LeaveSpace";
import { PageIcon } from "./PageIcon";
import { PageTree } from "./PageTree";
import { SpaceMembers } from "./SpaceMembers";
import { spaceName } from "./spaceName";

/**
 * The sidebar's spaces, each with its pages (PageTree), in the account's order (store/spaceOrder.ts): created from
 * the + beside their heading, and renamed, given an icon (as pages are, IconPickerPanel), shown a shared one's
 * members, moved up or down, and left from each one's menu. A space's heading also drags it onto the upper or lower
 * half of another, to go before or after it. All of it but the members and leaving works offline: a new space is made on the server with its first
 * push. New pages without a place of their own go into the space of the page last opened (useCurrentSpace).
 */
export function Spaces() {
  const store = useStore();
  const { spaces, select } = useCurrentSpace();
  const [editing, setEditing] = useState<{ kind: "create" } | { kind: "rename"; space: Space } | null>(null);
  // The space whose members are open, as the list has it now: its role may change while they're open.
  const [membersOf, setMembersOf] = useState<string | null>(null);
  const [leaving, setLeaving] = useState<Space | null>(null);
  const [iconOf, setIconOf] = useState<Space | null>(null);
  // The space being dragged, and where it would go: before or after another.
  const [dragged, setDragged] = useState<string | null>(null);
  const [drop, setDrop] = useState<{ space: string; after: boolean } | null>(null);

  if (!spaces) return null;
  const members = spaces.find((space) => space.id === membersOf);
  const order = spaces.map((space) => space.id);
  const move = (space: string, index: number) => void moveSpace(store, order, space, index);
  const dropAt = (event: DragEvent<HTMLElement>, space: string) => {
    const box = event.currentTarget.getBoundingClientRect();
    return { space, after: event.clientY > box.top + box.height / 2 };
  };

  return (
    <Box data-spaces>
      <Group justify="space-between" pr="xs" mb={4} wrap="nowrap">
        <Text size="xs" fw={600} c="dimmed" px="xs">
          {t("spaces.title")}
        </Text>
        <Tooltip label={t("spaces.new")} withArrow>
          <ActionIcon
            variant="subtle"
            color="gray"
            size="sm"
            onClick={() => setEditing({ kind: "create" })}
            aria-label={t("spaces.new")}
          >
            <IconPlus size={14} />
          </ActionIcon>
        </Tooltip>
      </Group>
      <Stack gap="sm">
        {spaces.map((space, index) => (
          <Box
            key={space.id}
            data-space-drop={drop?.space === space.id ? (drop.after ? "after" : "before") : undefined}
            // Only a space dragged by its heading: pages dragged in the trees are theirs.
            onDragOver={(event) => {
              if (dragged === null || dragged === space.id) return;
              event.preventDefault();
              event.dataTransfer.dropEffect = "move";
              const next = dropAt(event, space.id);
              if (drop?.space !== next.space || drop.after !== next.after) setDrop(next);
            }}
            onDragLeave={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget as Node | null) && drop?.space === space.id)
                setDrop(null);
            }}
            onDrop={(event) => {
              if (dragged === null || dragged === space.id) return;
              event.preventDefault();
              const { after } = dropAt(event, space.id);
              const others = order.filter((id) => id !== dragged);
              move(dragged, others.indexOf(space.id) + (after ? 1 : 0));
              setDrop(null);
              setDragged(null);
            }}
            style={{
              borderRadius: "var(--mantine-radius-sm)",
              boxShadow:
                drop?.space !== space.id
                  ? undefined
                  : drop.after
                    ? "0 2px 0 var(--mantine-primary-color-filled)"
                    : "0 -2px 0 var(--mantine-primary-color-filled)",
            }}
          >
            <PageTree
              space={space}
              icon={<SpaceIcon space={space} />}
              heading={{
                draggable: spaces.length > 1,
                onDragStart: (event) => {
                  setDragged(space.id);
                  event.dataTransfer.effectAllowed = "move";
                  event.dataTransfer.setData("text/plain", spaceName(space));
                },
                onDragEnd: () => {
                  setDragged(null);
                  setDrop(null);
                },
              }}
              menu={
                <SpaceMenu
                  space={space}
                  onMembers={() => setMembersOf(space.id)}
                  onRename={() => setEditing({ kind: "rename", space })}
                  onIcon={() => setIconOf(space)}
                  onMoveUp={index > 0 ? () => move(space.id, index - 1) : null}
                  onMoveDown={index < spaces.length - 1 ? () => move(space.id, index + 1) : null}
                  onLeave={() => setLeaving(space)}
                />
              }
            />
          </Box>
        ))}
      </Stack>
      <Modal opened={iconOf !== null} onClose={() => setIconOf(null)} title={t("spaces.iconTitle")} size={372}>
        {iconOf && (
          <IconPickerPanel
            // The space as the list has it now, so that a colour picked shows at once.
            value={spaces.find((space) => space.id === iconOf.id)?.icon ?? null}
            onPick={(icon) => void setSpaceIcon(store, iconOf.id, icon)}
            onClose={() => setIconOf(null)}
          />
        )}
      </Modal>
      {leaving && <LeaveSpace space={leaving} onClose={() => setLeaving(null)} />}
      {members && <SpaceMembers space={members} opened onClose={() => setMembersOf(null)} />}
      <Modal
        opened={editing !== null}
        onClose={() => setEditing(null)}
        title={editing?.kind === "rename" ? t("spaces.renameTitle") : t("spaces.createTitle")}
      >
        {editing && (
          <SpaceNameForm
            initial={editing.kind === "rename" ? (editing.space.name ?? spaceName(editing.space)) : ""}
            submit={editing.kind === "rename" ? t("spaces.renameSubmit") : t("spaces.createSubmit")}
            onCancel={() => setEditing(null)}
            onSubmit={async (name) => {
              if (editing.kind === "rename") {
                await renameSpace(store, editing.space.id, name);
              } else {
                select(await createSpace(store, name));
              }
              setEditing(null);
            }}
          />
        )}
      </Modal>
    </Box>
  );
}

/**
 * A space's menu, beside its name: its members, renaming it and its icon (its owner), moving it up or down among the
 * spaces (anyone: the order is the account's), and leaving it.
 */
function SpaceMenu({
  space,
  onMembers,
  onRename,
  onIcon,
  onMoveUp,
  onMoveDown,
  onLeave,
}: {
  space: Space;
  onMembers: () => void;
  onRename: () => void;
  onIcon: () => void;
  /** Null where it's first, or last. */
  onMoveUp: (() => void) | null;
  onMoveDown: (() => void) | null;
  onLeave: () => void;
}) {
  return (
    <Menu position="bottom-end">
      <Menu.Target>
        <ActionIcon
          variant="subtle"
          color="gray"
          size="sm"
          aria-label={t("spaces.actions", { name: spaceName(space) })}
        >
          <IconDots size={14} />
        </ActionIcon>
      </Menu.Target>
      <Menu.Dropdown>
        {!space.personal && (
          <Menu.Item leftSection={<IconUsers size={16} />} onClick={onMembers}>
            {t("spaces.members")}
          </Menu.Item>
        )}
        {space.role === "owner" && (
          <Menu.Item leftSection={<IconPencil size={16} />} onClick={onRename}>
            {t("spaces.rename")}
          </Menu.Item>
        )}
        {space.role === "owner" && (
          <Menu.Item leftSection={<IconIcons size={16} />} onClick={onIcon}>
            {t("spaces.icon")}
          </Menu.Item>
        )}
        {(onMoveUp || onMoveDown) && (
          <>
            <Menu.Divider />
            <Menu.Item leftSection={<IconArrowUp size={16} />} disabled={!onMoveUp} onClick={() => onMoveUp?.()}>
              {t("spaces.moveUp")}
            </Menu.Item>
            <Menu.Item leftSection={<IconArrowDown size={16} />} disabled={!onMoveDown} onClick={() => onMoveDown?.()}>
              {t("spaces.moveDown")}
            </Menu.Item>
          </>
        )}
        {!space.personal && (
          <>
            <Menu.Divider />
            <Menu.Item color="red" leftSection={<IconDoorExit size={16} />} onClick={onLeave}>
              {t("spaces.leave")}
            </Menu.Item>
          </>
        )}
      </Menu.Dropdown>
    </Menu>
  );
}

function SpaceNameForm({
  initial,
  submit,
  onCancel,
  onSubmit,
}: {
  initial: string;
  submit: string;
  onCancel: () => void;
  onSubmit: (name: string) => Promise<void>;
}) {
  const form = useForm({
    initialValues: { name: initial },
    validate: { name: (value) => (value.trim() === "" ? t("form.nameMissing") : null) },
  });

  return (
    <form onSubmit={form.onSubmit(({ name }) => onSubmit(name))}>
      <Stack>
        <TextInput label={t("spaces.name")} maxLength={SPACE_NAME_MAX} data-autofocus {...form.getInputProps("name")} />
        <Group justify="flex-end">
          <Button variant="default" onClick={onCancel}>
            {t("common.cancel")}
          </Button>
          <Button type="submit" loading={form.submitting}>
            {submit}
          </Button>
        </Group>
      </Stack>
    </form>
  );
}

/** A space's icon as a page's is shown, the stack on a plain tile while it has none, or the emoji it had before. */
function SpaceIcon({ space }: { space: Space }) {
  return (
    <span style={{ display: "flex", flexShrink: 0 }} data-space-icon={space.icon ?? undefined}>
      <PageIcon icon={space.icon} size={16} symbol={IconStack2} />
    </span>
  );
}
