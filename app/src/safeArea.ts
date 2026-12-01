import { rem } from "@mantine/core";

/**
 * The iPhone's safe area. The web app on the Home Screen runs under the status bar and above the Home indicator
 * (index.html: viewport-fit=cover, the status bar black-translucent), so what sits at an edge keeps out of these. They
 * are 0 everywhere else: in a browser's tab, on the desktop, and in the desktop app.
 */
export const safeArea = {
  top: "env(safe-area-inset-top, 0px)",
  right: "env(safe-area-inset-right, 0px)",
  bottom: "env(safe-area-inset-bottom, 0px)",
  left: "env(safe-area-inset-left, 0px)",
} as const;

/** A length plus the safe area at one edge. */
export function plusSafeArea(length: string, edge: keyof typeof safeArea): string {
  return `calc(${length} + ${safeArea[edge]})`;
}

/**
 * An AppShell's sections around the safe area (Shell, SharedScreen): the header grows by the status bar and keeps its
 * content below it, the sidebar's foot stays above the Home indicator, and the main area keeps clear of both sides in
 * landscape. Inline styles, which win over AppShell's own rules, built on the same variables.
 */
export const shellSafeArea = {
  header: { height: plusSafeArea(rem(52), "top") },
  headerStyle: { paddingTop: safeArea.top, paddingLeft: safeArea.left, paddingRight: safeArea.right },
  navbarStyle: {
    padding: "var(--mantine-spacing-sm)",
    paddingLeft: plusSafeArea("var(--mantine-spacing-sm)", "left"),
    paddingBottom: plusSafeArea("var(--mantine-spacing-sm)", "bottom"),
  },
  mainStyle: {
    paddingInlineStart: plusSafeArea("var(--app-shell-navbar-offset, 0rem) + var(--app-shell-padding)", "left"),
    paddingInlineEnd: plusSafeArea("var(--app-shell-padding)", "right"),
    paddingBottom: plusSafeArea("var(--app-shell-padding)", "bottom"),
  },
} as const;
