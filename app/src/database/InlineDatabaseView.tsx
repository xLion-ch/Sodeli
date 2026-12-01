import { ActionIcon, Group, Stack, Text, TextInput, Tooltip } from "@mantine/core";
import { IconArrowUpRight } from "@tabler/icons-react";
import { useNavigate } from "@tanstack/react-router";
import { usePageRoute } from "../store/viewing";
import { useState } from "react";
import { t } from "../i18n";
import { getPage, PAGE_TITLE_MAX, renamePage } from "../store/pages";
import { useLocalQuery, useStore } from "../store/useStore";
import { DatabaseView } from "./DatabaseView";

/** A database in a page: its title, a way to its own page, and its views. */
export function InlineDatabaseView({
  space,
  database,
  editable,
}: {
  space: string;
  database: string;
  editable: boolean;
}) {
  const navigate = useNavigate();
  const pageRoute = usePageRoute();
  const page = useLocalQuery((store) => getPage(store, space, database), [space, database]);
  if (page === undefined) return null;
  if (!page || page.kind !== "database") {
    return (
      <Text size="sm" c="dimmed" py={4}>
        {t("database.missing")}
      </Text>
    );
  }
  return (
    <Stack gap={4} py={4} data-inline-view={page.title}>
      <Group gap={4} wrap="nowrap">
        <InlineTitle space={space} database={database} title={page.title} editable={editable && !page.deleted} />
        <Tooltip label={t("database.openPage")} withArrow>
          <ActionIcon
            variant="subtle"
            color="gray"
            size="sm"
            aria-label={t("database.openPage")}
            onClick={() => void navigate(pageRoute(space, database))}
          >
            <IconArrowUpRight size={16} />
          </ActionIcon>
        </Tooltip>
      </Group>
      <DatabaseView space={space} database={database} editable={editable && !page.deleted} inline />
    </Stack>
  );
}

/** The database's title, saved as it's typed, taking in one from elsewhere while it isn't being edited. */
function InlineTitle({
  space,
  database,
  title,
  editable,
}: {
  space: string;
  database: string;
  title: string;
  editable: boolean;
}) {
  const store = useStore();
  const [value, setValue] = useState(title);
  const [stored, setStored] = useState(title);
  const [focused, setFocused] = useState(false);
  if (!focused && title !== stored) {
    setStored(title);
    setValue(title);
  }
  return (
    <TextInput
      variant="unstyled"
      value={value}
      readOnly={!editable}
      maxLength={PAGE_TITLE_MAX}
      placeholder={t("pages.untitled")}
      aria-label={t("database.inlineTitle")}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      onChange={(event) => {
        setValue(event.currentTarget.value);
        setStored(event.currentTarget.value);
        void renamePage(store, space, database, event.currentTarget.value);
      }}
      styles={{ input: { fontSize: "var(--mantine-h3-font-size)", fontWeight: 700 } }}
      style={{ flex: 1 }}
    />
  );
}
