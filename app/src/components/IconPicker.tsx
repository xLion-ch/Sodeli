import {
  ActionIcon,
  Box,
  Button,
  CheckIcon,
  ColorSwatch,
  Group,
  Popover,
  ScrollArea,
  SimpleGrid,
  Stack,
  Text,
} from "@mantine/core";
import { IconTrash } from "@tabler/icons-react";
import { type ReactNode, useState } from "react";
import { t } from "../i18n";
import type { TextId } from "../i18n/texts";
import { ICON_COLORS, ICON_GROUPS, type IconColor, iconValue, parseIcon } from "./pageIcons";

/**
 * A page's icon picked in a popover around its target (IconPickerPanel). A space's is picked in a dialog with the same
 * panel (SpaceSwitcher).
 */
export function IconPicker({
  value,
  onPick,
  disabled,
  children,
}: {
  value: string | null;
  onPick: (icon: string | null) => void;
  disabled?: boolean;
  children: ReactNode;
}) {
  const [opened, setOpened] = useState(false);

  return (
    <Popover
      opened={opened}
      onChange={setOpened}
      position="bottom-start"
      shadow="md"
      width={340}
      disabled={disabled}
      trapFocus
    >
      <Popover.Target>
        <Box display="inline-block" onClick={() => !disabled && setOpened((open) => !open)}>
          {children}
        </Box>
      </Popover.Target>
      <Popover.Dropdown p="xs">
        <IconPickerPanel value={value} onPick={onPick} onClose={() => setOpened(false)} />
      </Popover.Dropdown>
    </Popover>
  );
}

/**
 * An icon picked: a colour, then one of the app's icons in it, or none. Picking a colour while there is an icon gives
 * the icon that colour at once, without closing; picking an icon, or removing it, closes.
 */
export function IconPickerPanel({
  value,
  onPick,
  onClose,
}: {
  value: string | null;
  onPick: (icon: string | null) => void;
  onClose: () => void;
}) {
  const current = parseIcon(value);
  const [color, setColor] = useState<IconColor>(current?.kind === "icon" ? current.color : ICON_COLORS[0]);
  const pick = (icon: string | null) => {
    onClose();
    onPick(icon);
  };
  const pickColor = (next: IconColor) => {
    setColor(next);
    if (current?.kind === "icon") onPick(iconValue(current.name, next));
  };

  return (
    <Stack gap="xs">
      <Group gap={6} role="radiogroup" aria-label={t("icons.colors")}>
        {ICON_COLORS.map((option) => (
          <ColorSwatch
            key={option}
            component="button"
            type="button"
            role="radio"
            aria-checked={option === color}
            aria-label={t("icons.colorOption", { name: option })}
            color={`var(--mantine-color-${option}-6)`}
            size={20}
            onClick={() => pickColor(option)}
            style={{ color: "var(--mantine-color-white)", cursor: "pointer" }}
          >
            {option === color && <CheckIcon size={10} />}
          </ColorSwatch>
        ))}
      </Group>
      <ScrollArea.Autosize mah={280} type="auto" offsetScrollbars aria-label={t("icons.pick")}>
        <Stack gap="xs">
          {ICON_GROUPS.map((group) => (
            <Box key={group.id}>
              <Text size="xs" c="dimmed" fw={500} mb={4}>
                {t(`icons.group.${group.id}` as TextId)}
              </Text>
              <SimpleGrid cols={9} spacing={2} verticalSpacing={2}>
                {Object.entries(group.icons).map(([name, Icon]) => {
                  const selected = current?.kind === "icon" && current.name === name;
                  return (
                    <ActionIcon
                      key={name}
                      variant={selected ? "light" : "subtle"}
                      color={selected ? color : "gray"}
                      size="lg"
                      aria-label={t("icons.option", { name })}
                      aria-pressed={selected}
                      data-icon-option={name}
                      onClick={() => pick(iconValue(name, color))}
                    >
                      <Icon size={20} stroke={1.75} />
                    </ActionIcon>
                  );
                })}
              </SimpleGrid>
            </Box>
          ))}
        </Stack>
      </ScrollArea.Autosize>
      {value !== null && (
        <Button
          size="compact-sm"
          variant="subtle"
          color="red"
          leftSection={<IconTrash size={14} />}
          onClick={() => pick(null)}
        >
          {t("icons.remove")}
        </Button>
      )}
    </Stack>
  );
}
