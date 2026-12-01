import { ThemeIcon } from "@mantine/core";
import { type Icon, IconFileText, IconTable } from "@tabler/icons-react";
import type { CSSProperties } from "react";
import { parseIcon } from "./pageIcons";

/**
 * A page's icon as a tile of its colour (Mantine's ThemeIcon, light), a plain one with a page's or a database's symbol
 * while it has none, or the emoji it was given before icons. `size` is the tile's. A space's icon is the same, with
 * `symbol` its own (SpaceSwitcher).
 */
export function PageIcon({
  icon,
  size = 20,
  database = false,
  symbol,
}: {
  icon: string | null;
  size?: number;
  database?: boolean;
  /** The symbol while there is no icon, rather than a page's or a database's. */
  symbol?: Icon;
}) {
  const parsed = parseIcon(icon);
  if (parsed?.kind === "emoji") return <Emoji emoji={parsed.emoji} size={size} />;
  const Symbol = parsed ? parsed.Icon : (symbol ?? (database ? IconTable : IconFileText));
  return (
    <ThemeIcon
      variant={parsed ? "light" : "default"}
      color={parsed ? parsed.color : undefined}
      c={parsed ? undefined : "dimmed"}
      size={size}
      radius={size >= 32 ? "md" : "sm"}
      style={{ flexShrink: 0 }}
      data-page-icon={icon ?? undefined}
      aria-hidden
    >
      <Symbol size={Math.round(size * 0.68)} stroke={1.75} />
    </ThemeIcon>
  );
}

/**
 * The same for BlockNote's blocks and menus, where Mantine's components don't work: a plain element with the colours
 * ThemeIcon's light variant takes from the theme.
 */
export function PlainPageIcon({
  icon,
  size = 18,
  database = false,
}: {
  icon: string | null;
  size?: number;
  database?: boolean;
}) {
  const parsed = parseIcon(icon);
  if (parsed?.kind === "emoji") return <Emoji emoji={parsed.emoji} size={size} />;
  const Symbol = parsed ? parsed.Icon : database ? IconTable : IconFileText;
  const style: CSSProperties = {
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    width: size,
    height: size,
    flexShrink: 0,
    verticalAlign: "middle",
    borderRadius: "var(--mantine-radius-sm)",
    ...(parsed
      ? {
          background: `var(--mantine-color-${parsed.color}-light)`,
          color: `var(--mantine-color-${parsed.color}-light-color)`,
        }
      : {
          background: "var(--mantine-color-default)",
          border: "1px solid var(--mantine-color-default-border)",
          color: "var(--mantine-color-dimmed)",
        }),
  };
  return (
    <span aria-hidden style={style} data-page-icon={icon ?? undefined}>
      <Symbol size={Math.round(size * 0.68)} stroke={1.75} />
    </span>
  );
}

function Emoji({ emoji, size }: { emoji: string; size: number }) {
  return (
    <span
      aria-hidden
      style={{ fontSize: size * 0.8, lineHeight: 1, width: size, textAlign: "center", flexShrink: 0 }}
      data-page-icon={emoji}
    >
      {emoji}
    </span>
  );
}
