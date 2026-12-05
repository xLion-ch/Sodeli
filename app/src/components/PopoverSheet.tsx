import { Drawer, Popover, type PopoverProps } from "@mantine/core";
import { cloneElement, type MouseEvent, type ReactElement, type ReactNode, useState } from "react";
import { phone } from "../installed";

/**
 * A popover below its target, and on a phone a drawer from the foot of the screen instead, which has room for what's
 * in it and is closer to the thumb. Uncontrolled, the target's click opens it; controlled by `opened` and `onChange`,
 * the target opens it itself.
 */
export function PopoverSheet({
  target,
  title,
  opened,
  onChange,
  children,
  ...popover
}: {
  /** The button that opens it; it must take onClick. */
  target: ReactElement<{ onClick?: (event: MouseEvent) => void }>;
  /** The drawer's heading on a phone. */
  title: string;
  opened?: boolean;
  onChange?: (opened: boolean) => void;
  children: ReactNode;
} & Omit<PopoverProps, "opened" | "onChange" | "children">) {
  const [own, setOwn] = useState(false);
  if (!phone) {
    return (
      <Popover opened={opened} onChange={onChange} {...popover}>
        <Popover.Target>{target}</Popover.Target>
        <Popover.Dropdown>{children}</Popover.Dropdown>
      </Popover>
    );
  }
  const controlled = opened !== undefined;
  const open = controlled ? opened : own;
  const close = () => (controlled ? onChange?.(false) : setOwn(false));
  return (
    <>
      {controlled
        ? target
        : cloneElement(target, {
            onClick: (event: MouseEvent) => {
              target.props.onClick?.(event);
              setOwn(true);
            },
          })}
      <Drawer
        opened={open}
        onClose={close}
        position="bottom"
        title={title}
        data-sheet
        // As high as what's in it, up to most of the screen.
        styles={{
          content: { height: "auto", maxHeight: "85dvh", borderTopLeftRadius: 16, borderTopRightRadius: 16 },
        }}
      >
        {children}
      </Drawer>
    </>
  );
}
