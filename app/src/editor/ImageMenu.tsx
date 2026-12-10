import { Menu, Portal } from "@mantine/core";
import { IconCopy } from "@tabler/icons-react";
import { t } from "../i18n";
import { copyImage, type ImageMenuAt } from "./imageCopy";

/**
 * A right-click on an image in a page, in its own block or in the text: a menu of Sodeli's own, with Copy image, in
 * place of the browser's, which the desktop app doesn't have. Elsewhere in the text the browser's own menu shows.
 */
export function ImageMenu({ at, onClose }: { at: ImageMenuAt | null; onClose: () => void }) {
  if (!at) return null;
  return (
    <Portal>
      <Menu opened onChange={(opened) => !opened && onClose()} position="bottom-start" withinPortal>
        <Menu.Target>
          <div style={{ position: "fixed", left: at.x, top: at.y, width: 0, height: 0 }} aria-hidden />
        </Menu.Target>
        <Menu.Dropdown data-context-menu>
          <Menu.Item leftSection={<IconCopy size={16} />} onClick={() => void copyImage(at.image).catch(() => {})}>
            {t("image.copy")}
          </Menu.Item>
        </Menu.Dropdown>
      </Menu>
    </Portal>
  );
}
