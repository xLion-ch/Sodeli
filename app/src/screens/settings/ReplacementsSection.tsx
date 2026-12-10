import { ActionIcon, Button, Code, Group, SimpleGrid, Stack, Switch, Text, TextInput, Title } from "@mantine/core";
import { IconArrowNarrowRight, IconPlus, IconTrash } from "@tabler/icons-react";
import { type FormEvent, useState } from "react";
import { BUILT_IN } from "../../editor/textReplacements";
import { t } from "../../i18n";
import {
  changeAccountSettings,
  loadAccountSettings,
  OWN_REPLACEMENTS_MAX,
  REPLACEMENT_FROM_MAX,
  REPLACEMENT_TO_MAX,
} from "../../store/accountSettings";
import { personalSpace } from "../../store/favorites";
import { useLocalQuery, useStore } from "../../store/useStore";
import { SettingsSection } from "./SettingsSection";

/** Each of Sodeli's replacements once, as the settings show them. */
const SHOWN = BUILT_IN.filter(({ id }, index) => BUILT_IN.findIndex((other) => other.id === id) === index);

/**
 * Replacements while typing in pages (editor/textReplacements.ts), the same on all the account's devices: Sodeli's
 * own, each turned on or off, and the account's own, added and removed.
 */
export function ReplacementsSection() {
  const store = useStore();
  const settings = useLocalQuery(loadAccountSettings, []);
  // Where they go, which the first sync tells: until then, a change would go nowhere.
  const personal = useLocalQuery(personalSpace, []);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [error, setError] = useState<string | null>(null);
  if (!settings) return null;
  const { replacementsOff: off, ownReplacements: own } = settings;

  const add = (event: FormEvent) => {
    event.preventDefault();
    if (own.some((each) => each.from === from)) return setError(t("replacements.taken"));
    if (own.length >= OWN_REPLACEMENTS_MAX) return setError(t("replacements.full"));
    void changeAccountSettings(store, { ownReplacements: [...own, { from, to }] });
    setFrom("");
    setTo("");
    setError(null);
  };

  return (
    <SettingsSection id="replacements" title={t("replacements.title")} text={t("replacements.text")}>
      <Stack gap="xs">
        <Title order={5}>{t("replacements.builtIn")}</Title>
        <SimpleGrid cols={{ base: 2, xs: 3 }} spacing="xs" verticalSpacing="xs">
          {SHOWN.map(({ id, from: typed, to: becomes }) => (
            <Switch
              key={id}
              size="xs"
              checked={!off.includes(id)}
              disabled={!personal}
              aria-label={t("replacements.item", { from: typed, to: becomes })}
              data-replacement={id}
              label={<Shown from={typed} to={becomes} />}
              onChange={(event) =>
                void changeAccountSettings(store, {
                  replacementsOff: event.currentTarget.checked ? off.filter((other) => other !== id) : [...off, id],
                })
              }
            />
          ))}
        </SimpleGrid>
      </Stack>
      <Stack gap="xs">
        <div>
          <Title order={5}>{t("replacements.own")}</Title>
          <Text size="xs" c="dimmed">
            {t("replacements.ownText")}
          </Text>
        </div>
        {own.length === 0 ? (
          <Text size="sm" c="dimmed">
            {t("replacements.none")}
          </Text>
        ) : (
          <Stack gap={4} data-own-replacements>
            {own.map((each) => (
              <Group key={each.from} gap="xs" wrap="nowrap" justify="space-between" data-own-replacement={each.from}>
                <Shown from={each.from} to={each.to} />
                <ActionIcon
                  variant="subtle"
                  color="gray"
                  disabled={!personal}
                  aria-label={t("replacements.remove", { from: each.from })}
                  onClick={() =>
                    void changeAccountSettings(store, {
                      ownReplacements: own.filter((other) => other.from !== each.from),
                    })
                  }
                >
                  <IconTrash size={16} />
                </ActionIcon>
              </Group>
            ))}
          </Stack>
        )}
        <form onSubmit={add}>
          <Group gap="xs" align="flex-start" wrap="nowrap">
            <TextInput
              size="xs"
              w={110}
              aria-label={t("replacements.from")}
              placeholder={t("replacements.from")}
              maxLength={REPLACEMENT_FROM_MAX}
              value={from}
              error={error}
              onChange={(event) => {
                setFrom(event.currentTarget.value.trim());
                setError(null);
              }}
            />
            <TextInput
              size="xs"
              style={{ flex: 1 }}
              aria-label={t("replacements.to")}
              placeholder={t("replacements.to")}
              maxLength={REPLACEMENT_TO_MAX}
              value={to}
              onChange={(event) => setTo(event.currentTarget.value)}
            />
            <Button
              type="submit"
              size="xs"
              variant="default"
              leftSection={<IconPlus size={14} />}
              disabled={!personal || from === "" || to === ""}
            >
              {t("replacements.add")}
            </Button>
          </Group>
        </form>
      </Stack>
    </SettingsSection>
  );
}

/** A replacement as the settings show it: what's typed, an arrow, and what it becomes. */
function Shown({ from, to }: { from: string; to: string }) {
  return (
    <Group gap={6} wrap="nowrap" style={{ minWidth: 0 }}>
      <Code style={{ whiteSpace: "pre" }}>{from}</Code>
      <IconArrowNarrowRight size={14} color="var(--mantine-color-dimmed)" style={{ flexShrink: 0 }} />
      <Text size="sm" truncate>
        {to}
      </Text>
    </Group>
  );
}
