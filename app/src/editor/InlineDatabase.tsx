import { createReactBlockSpec } from "@blocknote/react";
import "./inlineDatabase.css";
import { InlineDatabaseSlot } from "./InlineDatabaseSlot";

/**
 * An inline database: a database whose parent is the page, shown in it as a block. Its views are the database's own,
 * the same as on its page. Removing the block moves the database into the trash (store/blocks.ts).
 */
export const createInlineDatabase = createReactBlockSpec(
  {
    type: "database",
    propSchema: { database: { default: "" } },
    content: "none",
  },
  {
    render: ({ block, editor }) => (
      <InlineDatabaseSlot block={block.id} database={block.props.database} editor={editor} />
    ),
  },
);
