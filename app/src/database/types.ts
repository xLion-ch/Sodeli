import {
  IconAlignLeft,
  IconArrowUpRight,
  IconCalendar,
  IconCircleChevronDown,
  IconHash,
  IconFileText,
  IconLink,
  IconPaperclip,
  IconPhoto,
  IconSquareCheck,
  IconTags,
} from "@tabler/icons-react";
import { t } from "../i18n";
import type { TextId } from "../i18n/texts";
import type { PropertyType } from "../store/databases";

/** Each property type's icon, and the title column's. */
export const TYPE_ICONS = {
  title: IconFileText,
  text: IconAlignLeft,
  number: IconHash,
  select: IconCircleChevronDown,
  multiSelect: IconTags,
  date: IconCalendar,
  checkbox: IconSquareCheck,
  url: IconLink,
  image: IconPhoto,
  file: IconPaperclip,
  relation: IconArrowUpRight,
} as const;

export function typeName(type: PropertyType): string {
  return t(`database.type.${type}` as TextId);
}
