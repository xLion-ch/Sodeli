/**
 * Records in a tree, by the parent each names: pages in a space, blocks in a page. The tree is drawn the same on every
 * device, whatever order changes arrived in.
 */

/**
 * Each item's parent as the tree shows it: a parent that isn't there (not synced yet, or not among `items`) puts the
 * item at the top, and so does a cycle, which two devices moving items into each other can make, for the item of the
 * cycle with the lowest id.
 */
export function effectiveParents(items: { id: string; parent: string | null }[]): Map<string, string | null> {
  const ids = new Set(items.map((item) => item.id));
  const parents = new Map<string, string | null>();
  for (const item of items) {
    parents.set(item.id, item.parent !== null && ids.has(item.parent) ? item.parent : null);
  }
  for (const item of items) {
    const path: string[] = [];
    let id: string | null = item.id;
    while (id !== null && !path.includes(id)) {
      path.push(id);
      id = parents.get(id) ?? null;
    }
    if (id === null) continue;
    const cycle = path.slice(path.indexOf(id));
    parents.set(
      cycle.reduce((lowest, member) => (member < lowest ? member : lowest)),
      null,
    );
  }
  return parents;
}
