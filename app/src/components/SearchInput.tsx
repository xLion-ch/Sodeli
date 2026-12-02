import { ActionIcon, TextInput, type TextInputProps } from "@mantine/core";
import { IconSearch, IconX } from "@tabler/icons-react";
import { type Ref, useRef } from "react";
import { t } from "../i18n";

/**
 * A field to search or filter by: a magnifier on the left unless `leftSection` says otherwise, and, once it holds
 * something, a button on the right that empties it (`onClear`) and leaves the focus in it.
 */
export function SearchInput({
  value,
  onClear,
  ref,
  leftSection,
  ...props
}: Omit<TextInputProps, "value" | "rightSection"> & {
  value: string;
  onClear: () => void;
  ref?: Ref<HTMLInputElement>;
}) {
  const own = useRef<HTMLInputElement | null>(null);
  const size = props.size === "xs" ? 12 : 14;
  return (
    <TextInput
      {...props}
      ref={(element) => {
        own.current = element;
        if (typeof ref === "function") ref(element);
        else if (ref) ref.current = element;
      }}
      value={value}
      leftSection={leftSection === undefined ? <IconSearch size={size + 4} /> : leftSection}
      rightSectionPointerEvents="all"
      rightSection={
        value === "" ? undefined : (
          <ActionIcon
            variant="subtle"
            color="gray"
            size={props.size === "xs" ? "xs" : "sm"}
            aria-label={t("search.clear")}
            // The field keeps the focus.
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => {
              onClear();
              own.current?.focus();
            }}
          >
            <IconX size={size} />
          </ActionIcon>
        )
      }
    />
  );
}
