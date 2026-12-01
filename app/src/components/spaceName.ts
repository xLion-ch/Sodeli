import { t } from "../i18n";
import type { Space } from "../store/spaces";
import { emojiOf } from "./pageIcons";

/** A space's name as shown: its own, or "Personal" for the personal space until it's renamed. */
export function spaceName(space: Pick<Space, "name" | "personal">): string {
  return space.name ?? (space.personal ? t("spaces.personal") : t("spaces.untitled"));
}

/** A space's name where only text fits: with the emoji it was given before icons, if it has one, before it. */
export function spaceLabel(space: Pick<Space, "name" | "personal" | "icon">): string {
  const emoji = emojiOf(space.icon);
  return emoji ? `${emoji} ${spaceName(space)}` : spaceName(space);
}
