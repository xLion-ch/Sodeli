import { editorHasBlockWithType } from "@blocknote/core";
import { SideMenuExtension } from "@blocknote/core/extensions";
import {
  BlockColorsItem,
  blockTypeSelectItems,
  type BlockTypeSelectItem,
  DragHandleMenu,
  RemoveBlockItem,
  SideMenu,
  type SideMenuProps,
  TableColumnHeaderItem,
  TableRowHeaderItem,
  useBlockNoteEditor,
  useComponentsContext,
  useDictionary,
  useExtensionState,
  usePortalElement,
} from "@blocknote/react";
import { IconInfoCircle } from "@tabler/icons-react";
import { t } from "../i18n";
import { schema } from "./schema";

/** The side menu beside a block: BlockNote's, with "Turn into" in its six dots' menu. */
export function PageSideMenu(props: SideMenuProps) {
  return <SideMenu {...props} dragHandleMenu={PageDragHandleMenu} />;
}

/** The six dots' menu: delete, turn into another type of text block, colours, a table's headers. */
function PageDragHandleMenu() {
  const dictionary = useDictionary();
  return (
    <DragHandleMenu>
      <RemoveBlockItem>{dictionary.drag_handle.delete_menuitem}</RemoveBlockItem>
      <TurnIntoItem />
      <BlockColorsItem>{dictionary.drag_handle.colors_menuitem}</BlockColorsItem>
      <TableRowHeaderItem>{dictionary.drag_handle.header_row_menuitem}</TableRowHeaderItem>
      <TableColumnHeaderItem>{dictionary.drag_handle.header_column_menuitem}</TableColumnHeaderItem>
    </DragHandleMenu>
  );
}

/**
 * The types a block of text turns into, as BlockNote's block type select offers them (paragraph, headings, lists,
 * quote, code…) and the callout; the block's own ticked. Only for a block of one of those types: a picture or a
 * database doesn't turn into text.
 */
function TurnIntoItem() {
  const Components = useComponentsContext()!;
  const portalElement = usePortalElement();
  const editor = useBlockNoteEditor(schema);
  const block = useExtensionState(SideMenuExtension, { editor, selector: (state) => state?.block });
  if (block === undefined) return null;
  const all: BlockTypeSelectItem[] = [
    ...blockTypeSelectItems(editor),
    { name: t("editor.callout"), type: "callout", icon: IconInfoCircle },
  ];
  const items = all.filter((item) =>
    editorHasBlockWithType(
      editor,
      item.type,
      Object.fromEntries(Object.entries(item.props ?? {}).map(([name, value]) => [name, typeof value])) as Record<
        string,
        "string" | "number" | "boolean"
      >,
    ),
  );
  const isCurrent = (item: BlockTypeSelectItem) =>
    item.type === block.type &&
    Object.entries(item.props ?? {}).every(([name, value]) => (block.props as Record<string, unknown>)[name] === value);
  if (!items.some(isCurrent)) return null;
  return (
    <Components.Generic.Menu.Root position="right" sub={true} portalElement={portalElement}>
      <Components.Generic.Menu.Trigger sub={true}>
        <Components.Generic.Menu.Item className="bn-menu-item" subTrigger={true}>
          {t("editor.turnInto")}
        </Components.Generic.Menu.Item>
      </Components.Generic.Menu.Trigger>
      <Components.Generic.Menu.Dropdown sub={true} className="bn-menu-dropdown">
        {items.map((item) => {
          const Icon = item.icon;
          return (
            <Components.Generic.Menu.Item
              key={item.name}
              className="bn-menu-item"
              icon={<Icon size={16} />}
              checked={isCurrent(item)}
              onClick={() => {
                editor.focus();
                // A type the filter above found in the schema, with props of its own.
                editor.updateBlock(block, {
                  type: item.type as keyof typeof schema.blockSchema,
                  props: item.props as never,
                });
              }}
            >
              {item.name}
            </Components.Generic.Menu.Item>
          );
        })}
      </Components.Generic.Menu.Dropdown>
    </Components.Generic.Menu.Root>
  );
}
