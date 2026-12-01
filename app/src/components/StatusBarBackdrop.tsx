import { Box } from "@mantine/core";
import { safeArea } from "../safeArea";

/**
 * What's behind the status bar. A black-translucent status bar always has white text, which a light page would hide,
 * so it gets the colour of the app's icon in both colour schemes. As high as the safe area at the top: nothing where
 * that is 0.
 */
export function StatusBarBackdrop() {
  return (
    <Box
      aria-hidden
      data-status-bar
      pos="fixed"
      top={0}
      left={0}
      right={0}
      h={safeArea.top}
      bg="teal.7"
      style={{ zIndex: 10000, pointerEvents: "none" }}
    />
  );
}
