import type { EditorBlock } from "./blocks";
import { blockText } from "./search";
import type { Snapshot } from "./versions";

/** What happened to a block between two versions. */
export interface BlockChange {
  id: string;
  kind: "added" | "removed" | "changed";
  /** The block's type (paragraph, heading…), as it is after, or was before for a removed one. */
  type: string;
  /** How deep it's nested. */
  depth: number;
  text: string;
  /** For a changed block, its text before, if that changed. */
  before?: string;
}

export interface VersionDiff {
  title: { before: string; after: string } | null;
  icon: { before: string | null; after: string | null } | null;
  /** A database row's cells that changed, by property id. */
  cells: string[];
  blocks: BlockChange[];
  /** Whether nothing at all changed. */
  same: boolean;
}

/**
 * What changed from one version of a page to the next: its title and icon, a row's cells, and the blocks that came, went or
 * changed (their type, props or text), in the page's order, with the removed ones where they were. Without a version
 * before, every block came.
 */
export function diffVersions(before: Snapshot | null, after: Snapshot): VersionDiff {
  const old = new Map(flatten(before?.blocks ?? []).map((entry) => [entry.block.id, entry]));
  const now = flatten(after.blocks);
  const ids = new Set(now.map((entry) => entry.block.id));
  const blocks: BlockChange[] = [];

  for (const { block, depth } of now) {
    const was = old.get(block.id);
    const text = blockText(block.content);
    if (!was) {
      blocks.push({ id: block.id, kind: "added", type: block.type, depth, text });
      continue;
    }
    const wasText = blockText(was.block.content);
    if (
      was.block.type !== block.type ||
      JSON.stringify(was.block.props) !== JSON.stringify(block.props) ||
      JSON.stringify(was.block.content ?? null) !== JSON.stringify(block.content ?? null)
    ) {
      blocks.push({
        id: block.id,
        kind: "changed",
        type: block.type,
        depth,
        text,
        ...(wasText !== text ? { before: wasText } : {}),
      });
    }
  }

  // Every block in the order of both versions: the new one's, with each removed block after the block that came
  // before it in the old one (or first).
  const order = now.map((entry) => entry.block.id);
  const changes = new Map(blocks.map((change) => [change.id, change]));
  let previous: string | null = null;
  for (const { block, depth } of flatten(before?.blocks ?? [])) {
    if (!ids.has(block.id)) {
      changes.set(block.id, { id: block.id, kind: "removed", type: block.type, depth, text: blockText(block.content) });
      order.splice(previous === null ? 0 : order.indexOf(previous) + 1, 0, block.id);
    }
    previous = block.id;
  }
  const result = order.flatMap((id) => changes.get(id) ?? []);

  const title = (before?.title ?? "") !== after.title ? { before: before?.title ?? "", after: after.title } : null;
  const icon = (before?.icon ?? null) !== after.icon ? { before: before?.icon ?? null, after: after.icon } : null;
  const was = before?.cells ?? {};
  const is = after.cells ?? {};
  const cells = [...new Set([...Object.keys(was), ...Object.keys(is)])].filter(
    (property) => JSON.stringify(was[property] ?? null) !== JSON.stringify(is[property] ?? null),
  );
  return {
    title,
    icon,
    cells,
    blocks: result,
    same: !title && !icon && cells.length === 0 && result.length === 0,
  };
}

function flatten(blocks: EditorBlock[], depth = 0): { block: EditorBlock; depth: number }[] {
  return blocks.flatMap((block) => [{ block, depth }, ...flatten(block.children, depth + 1)]);
}
