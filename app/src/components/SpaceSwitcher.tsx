import { Badge, Button, Group, Menu, Modal, Stack, Text, TextInput, UnstyledButton } from "@mantine/core";
import { useForm } from "@mantine/form";
import {
  IconCheck,
  IconDoorExit,
  IconIcons,
  IconPencil,
  IconPlus,
  IconSelector,
  IconStack2,
  IconUsers,
} from "@tabler/icons-react";
import { useState } from "react";
import { t } from "../i18n";
import { createSpace, renameSpace, setSpaceIcon, type Space, SPACE_NAME_MAX } from "../store/spaces";
import { useCurrentSpace } from "../store/useCurrentSpace";
import { useStore } from "../store/useStore";
import { IconPickerPanel } from "./IconPicker";
import { PageIcon } from "./PageIcon";
import { spaceName } from "./spaceName";
import { LeaveSpace } from "./LeaveSpace";
import { SpaceMembers } from "./SpaceMembers";

/**
 * The sidebar's space, with its icon: which one the page tree shows, switched, created, renamed and given an icon (as
 * pages are, IconPickerPanel) from its menu, which also opens a shared space's members, and leaves one. All of it but
 * the members and leaving works offline: a new space is made on the server with its first push.
 */
export function SpaceSwitcher() {
  const store = useStore();
  const { spaces, current, select } = useCurrentSpace();
  const [editing, setEditing] = useState<{ kind: "create" } | { kind: "rename"; space: Space } | null>(null);
  // The space whose members are open, as the list has it now: its role may change while they're open.
  const [membersOf, setMembersOf] = useState<string | null>(null);
  const [leaving, setLeaving] = useState<Space | null>(null);
  const [iconOf, setIconOf] = useState<Space | null>(null);

  if (!spaces || !current) return null;
  const members = spaces.find((space) => space.id === membersOf);

  return (
    <>
      <Menu position="bottom-start" width="target">
        <Menu.Target>
          <UnstyledButton
            w="100%"
            p="xs"
            style={{ borderRadius: "var(--mantine-radius-md)" }}
            aria-label={t("spaces.switch")}
            data-space={current.id}
          >
            <Group gap="sm" wrap="nowrap">
              <SpaceIcon space={current} />
              <Text size="sm" fw={500} truncate style={{ flex: 1 }}>
                {spaceName(current)}
              </Text>
              {current.role === "reader" && (
                <Badge size="xs" variant="light" color="gray" style={{ flexShrink: 0 }}>
                  {t("spaces.readOnly")}
                </Badge>
              )}
              <IconSelector size={14} />
            </Group>
          </UnstyledButton>
        </Menu.Target>
        <Menu.Dropdown>
          <Menu.Label>{t("spaces.title")}</Menu.Label>
          {spaces.map((space) => (
            <Menu.Item
              key={space.id}
              onClick={() => select(space.id)}
              leftSection={<SpaceIcon space={space} />}
              rightSection={space.id === current.id ? <IconCheck size={14} /> : null}
            >
              {spaceName(space)}
            </Menu.Item>
          ))}
          <Menu.Divider />
          {!current.personal && (
            <Menu.Item leftSection={<IconUsers size={16} />} onClick={() => setMembersOf(current.id)}>
              {t("spaces.members")}
            </Menu.Item>
          )}
          {current.role === "owner" && (
            <Menu.Item
              leftSection={<IconPencil size={16} />}
              onClick={() => setEditing({ kind: "rename", space: current })}
            >
              {t("spaces.rename")}
            </Menu.Item>
          )}
          {current.role === "owner" && (
            <Menu.Item leftSection={<IconIcons size={16} />} onClick={() => setIconOf(current)}>
              {t("spaces.icon")}
            </Menu.Item>
          )}
          <Menu.Item leftSection={<IconPlus size={16} />} onClick={() => setEditing({ kind: "create" })}>
            {t("spaces.create")}
          </Menu.Item>
          {!current.personal && (
            <>
              <Menu.Divider />
              <Menu.Item color="red" leftSection={<IconDoorExit size={16} />} onClick={() => setLeaving(current)}>
                {t("spaces.leave")}
              </Menu.Item>
            </>
          )}
        </Menu.Dropdown>
      </Menu>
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
    </>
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
      <PageIcon icon={space.icon} size={22} symbol={IconStack2} />
    </span>
  );
}
