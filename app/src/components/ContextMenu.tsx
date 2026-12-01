import { Menu, Portal } from "@mantine/core";
import { useLongPress } from "@mantine/hooks";
import { cloneElement, type MouseEvent, type ReactElement, type ReactNode, type TouchEvent, useState } from "react";

/** Where the browser's own menu belongs: text being edited, for copying and pasting. */
function editable(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    target.closest("input, textarea, select, [contenteditable=''], [contenteditable='true']") !== null
  );
}

/**
 * A right-click menu at the pointer, and on a touch screen a long press: the same items as a row's three dots, which
 * stay for those who don't right-click. Its own menu, apart from the dots', so that each opens where it should. In a
 * text field the browser's own menu shows, for copying and pasting. The child must take onContextMenu and touch
 * handlers, as Mantine's components and plain elements do.
 */
export function ContextMenu({
  children,
  items,
  disabled = false,
}: {
  children: ReactElement<ChildProps>;
  /** Menu.Item and the like. */
  items: ReactNode;
  disabled?: boolean;
}) {
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const longPress = useLongPress(
    (event) => {
      const touch = (event as TouchEvent).touches[0] ?? (event as TouchEvent).changedTouches[0];
      if (disabled || !touch || editable(event.target)) return;
      setAt({ x: touch.clientX, y: touch.clientY });
    },
    {
      events: ["touch"],
      threshold: 500,
      cancelOnMove: true,
      // The finger let go after a long press: no click on what's under it, such as a link.
      onFinish: (event) => event.preventDefault(),
    },
  );
  const onContextMenu = (event: MouseEvent) => {
    children.props.onContextMenu?.(event);
    if (disabled || event.defaultPrevented || editable(event.target)) return;
    event.preventDefault();
    // Android fires this on a long press too, which has opened the menu at the same place already.
    setAt({ x: event.clientX, y: event.clientY });
  };
  const child = cloneElement(children, {
    onContextMenu,
    onTouchStart: longPress.onTouchStart,
    onTouchEnd: longPress.onTouchEnd,
    onTouchMove: longPress.onTouchMove,
    onTouchCancel: longPress.onTouchCancel,
  });
  return (
    <>
      {child}
      {at && (
        <Portal>
          <Menu opened onChange={(opened) => !opened && setAt(null)} position="bottom-start" withinPortal>
            <Menu.Target>
              <div style={{ position: "fixed", left: at.x, top: at.y, width: 0, height: 0 }} aria-hidden />
            </Menu.Target>
            <Menu.Dropdown data-context-menu>{items}</Menu.Dropdown>
          </Menu>
        </Portal>
      )}
    </>
  );
}

interface ChildProps {
  onContextMenu?: (event: MouseEvent) => void;
  onTouchStart?: (event: TouchEvent) => void;
  onTouchEnd?: (event: TouchEvent) => void;
  onTouchMove?: (event: TouchEvent) => void;
  onTouchCancel?: (event: TouchEvent) => void;
}
