import { ActionIcon, Alert, Avatar, Badge, Button, Group, Loader, Modal, Select, Stack, Text } from "@mantine/core";
import { IconAlertCircle, IconX } from "@tabler/icons-react";
import { useEffect, useState } from "react";
import { ApiError, api, type Member, type Role, type ServerUser } from "../api/client";
import { useSession } from "../auth/session";
import { t } from "../i18n";
import type { Space } from "../store/spaces";
import { useSyncer } from "../store/useStore";
import { formError } from "./formErrors";
import { spaceName } from "./spaceName";

const ROLES: readonly Role[] = ["owner", "editor", "reader"];

/** A role's name. */
function roleName(role: Role): string {
  return t(`members.${role}`);
}

/**
 * A space's members, which every member sees, and which its owners change: they add the server's other users to it,
 * as owners, editors or readers, change their roles, and take them out. It needs the server: members are the
 * server's to keep, not records in the space.
 */
export function SpaceMembers({ space, opened, onClose }: { space: Space; opened: boolean; onClose: () => void }) {
  return (
    <Modal opened={opened} onClose={onClose} title={t("members.title", { space: spaceName(space) })} size="lg">
      {opened && <MembersList space={space} />}
    </Modal>
  );
}

function MembersList({ space }: { space: Space }) {
  const session = useSession();
  const syncer = useSyncer();
  const owner = space.role === "owner";
  const [members, setMembers] = useState<Member[] | null>(null);
  const [users, setUsers] = useState<ServerUser[]>([]);
  const [error, setError] = useState<string | null>(null);
  // Counts up to load the list again.
  const [loads, setLoads] = useState(0);

  const add = (user: number, role: Role) => change(() => api.share(space.id, user, role));

  useEffect(() => {
    const controller = new AbortController();
    Promise.all([api.members(space.id, controller.signal), owner ? api.users(controller.signal) : { users: [] }])
      .then(([{ members }, { users }]) => {
        setMembers(members);
        setUsers(users);
        setError(null);
      })
      .catch((caught: unknown) => {
        if (controller.signal.aborted) return;
        // A space made on this device that hasn't reached the server yet.
        setError(caught instanceof ApiError && caught.status === 404 ? t("members.notSynced") : errorText(caught));
      });
    return () => controller.abort();
  }, [space.id, owner, loads]);

  /** Runs a change of the members, then lists them again, and syncs: this account's own role may have changed. */
  const change = async (work: () => Promise<void>) => {
    try {
      await work();
      setError(null);
    } catch (caught) {
      setError(errorText(caught));
    }
    setLoads((count) => count + 1);
    void syncer.sync();
  };

  const others = users.filter((user) => !members?.some((member) => member.id === user.id));

  return (
    <Stack>
      <Text size="sm" c="dimmed">
        {t("members.text")}
      </Text>
      {error && (
        <Alert color="red" icon={<IconAlertCircle />}>
          {error}
        </Alert>
      )}
      {!members && !error && <Loader size="sm" />}
      {members && (
        <Stack gap="sm" data-members>
          {members.map((member) => {
            const you = member.id === session?.user.id;
            return (
              <Group key={member.id} justify="space-between" wrap="nowrap" data-member={member.email}>
                <Group gap="sm" wrap="nowrap" style={{ minWidth: 0 }}>
                  <Avatar name={member.name} color="initials" size="sm" />
                  <div style={{ minWidth: 0 }}>
                    <Group gap="xs" wrap="nowrap">
                      <Text size="sm" fw={500} truncate>
                        {member.name}
                      </Text>
                      {you && (
                        <Badge size="xs" variant="light">
                          {t("members.you")}
                        </Badge>
                      )}
                    </Group>
                    <Text size="xs" c="dimmed" truncate>
                      {member.email}
                    </Text>
                  </div>
                </Group>
                {owner ? (
                  <Group gap="xs" wrap="nowrap">
                    <RoleSelect
                      value={member.role}
                      label={t("members.role")}
                      onChange={(role) => void change(() => api.setRole(space.id, member.id, role))}
                    />
                    {!you && (
                      <ActionIcon
                        variant="subtle"
                        color="red"
                        aria-label={t("members.remove", { name: member.name })}
                        onClick={() => void change(() => api.removeMember(space.id, member.id))}
                      >
                        <IconX size={16} />
                      </ActionIcon>
                    )}
                  </Group>
                ) : (
                  <Badge variant="light" color="gray">
                    {roleName(member.role)}
                  </Badge>
                )}
              </Group>
            );
          })}
        </Stack>
      )}
      {owner && members && <AddMember users={others} onAdd={(user, role) => add(user, role)} />}
    </Stack>
  );
}

function AddMember({ users, onAdd }: { users: ServerUser[]; onAdd: (user: number, role: Role) => Promise<void> }) {
  const [user, setUser] = useState<string | null>(null);
  const [role, setRole] = useState<Role>("editor");
  const [adding, setAdding] = useState(false);

  if (users.length === 0) {
    return (
      <Text size="sm" c="dimmed">
        {t("members.everyone")}
      </Text>
    );
  }

  return (
    <Group align="flex-end" wrap="nowrap">
      <Select
        label={t("members.person")}
        placeholder={t("members.personPlaceholder")}
        data={users.map((option) => ({ value: String(option.id), label: `${option.name} (${option.email})` }))}
        value={user}
        onChange={setUser}
        searchable
        style={{ flex: 1 }}
      />
      <RoleSelect value={role} label={t("members.role")} onChange={setRole} />
      <Button
        disabled={user === null}
        loading={adding}
        onClick={() => {
          if (user === null) return;
          setAdding(true);
          void onAdd(Number(user), role).finally(() => {
            setAdding(false);
            setUser(null);
          });
        }}
      >
        {t("members.add")}
      </Button>
    </Group>
  );
}

function RoleSelect({ value, label, onChange }: { value: Role; label: string; onChange: (role: Role) => void }) {
  return (
    <Select
      aria-label={label}
      data={ROLES.map((role) => ({ value: role, label: roleName(role) }))}
      value={value}
      onChange={(next) => {
        if (next) onChange(next as Role);
      }}
      allowDeselect={false}
      w={130}
    />
  );
}

function errorText(error: unknown): string {
  if (error instanceof ApiError && error.code === "last-owner") return t("members.lastOwner");
  return formError(error).message;
}
