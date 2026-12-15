import "fake-indexeddb/auto";
import { afterEach, describe, expect, it } from "vitest";
import { deleteDatabase } from "./db";
import {
  createPage,
  linkingPages,
  listPages,
  movePage,
  movePageToEnd,
  type Page,
  purgePage,
  type PageNode,
  pageTree,
  renamePage,
  setPageIcon,
  restorePage,
  subpagesOf,
  trashedPages,
  trashPage,
} from "./pages";
import { LocalStore } from "./store";
import { effectiveParents } from "./tree";

const NAME = "sodeli-pages-test";
const SPACE = "space";
let store: LocalStore;

afterEach(async () => {
  store?.close();
  await deleteDatabase(NAME);
});

function page(id: string, parent: string | null, position = "V", deleted = false): Page {
  return {
    id,
    space: SPACE,
    title: id,
    parent,
    position,
    deleted,
    deletedAt: null,
    numberHeadings: false,
    icon: null,
    cover: null,
    kind: "page",
  };
}

/** The tree as titles, children in brackets. */
function shape(nodes: PageNode[]): unknown[] {
  return nodes.map((node) => (node.children.length ? [node.title, shape(node.children)] : node.title));
}

async function tree(): Promise<unknown[]> {
  return shape(pageTree(await listPages(store, SPACE)));
}

describe("pages", () => {
  it("creates pages at the end of their parent, and renames them", async () => {
    store = await LocalStore.openNamed(NAME);
    const a = await createPage(store, SPACE, null);
    const b = await createPage(store, SPACE, null);
    const a1 = await createPage(store, SPACE, a);
    await renamePage(store, SPACE, a, "A");
    await renamePage(store, SPACE, b, "B");
    await renamePage(store, SPACE, a1, "A1");

    expect(await tree()).toEqual([["A", ["A1"]], "B"]);
  });

  it("moves a page to the end of another's subpages, or of the top, but never into itself", async () => {
    store = await LocalStore.openNamed(NAME);
    const ids: Record<string, string> = {};
    for (const title of ["A", "B", "C"]) {
      ids[title] = await createPage(store, SPACE, null);
      await renamePage(store, SPACE, ids[title], title);
    }
    const b1 = await createPage(store, SPACE, ids.B!);
    await renamePage(store, SPACE, b1, "B1");
    await movePageToEnd(store, SPACE, ids.A!, ids.B!);
    expect(await tree()).toEqual([["B", ["B1", "A"]], "C"]);

    await movePageToEnd(store, SPACE, ids.B!, b1);
    expect(await tree()).toEqual([["B", ["B1", "A"]], "C"]);

    await movePageToEnd(store, SPACE, ids.A!, null);
    expect(await tree()).toEqual([["B", ["B1"]], "C", "A"]);
  });

  it("moves pages between siblings and under others, but never into themselves", async () => {
    store = await LocalStore.openNamed(NAME);
    const ids: Record<string, string> = {};
    for (const title of ["A", "B", "C"]) {
      ids[title] = await createPage(store, SPACE, null);
      await renamePage(store, SPACE, ids[title], title);
    }
    await movePage(store, SPACE, ids.C!, null, null, ids.A!);
    expect(await tree()).toEqual(["C", "A", "B"]);

    await movePage(store, SPACE, ids.A!, ids.B!, null, null);
    expect(await tree()).toEqual(["C", ["B", ["A"]]]);

    await movePage(store, SPACE, ids.B!, ids.A!, null, null);
    expect(await tree()).toEqual(["C", ["B", ["A"]]]);

    await movePage(store, SPACE, ids.A!, null, ids.C!, ids.B!);
    expect(await tree()).toEqual(["C", "A", "B"]);
  });

  it("trashes a page with its subpages, and restores them together", async () => {
    store = await LocalStore.openNamed(NAME);
    const a = await createPage(store, SPACE, null);
    const a1 = await createPage(store, SPACE, a);
    await renamePage(store, SPACE, a, "A");
    await renamePage(store, SPACE, a1, "A1");

    await trashPage(store, SPACE, a);
    expect(await tree()).toEqual([]);
    expect(trashedPages(await listPages(store, SPACE)).map((page) => page.title)).toEqual(["A"]);

    await restorePage(store, SPACE, a);
    expect(await tree()).toEqual([["A", ["A1"]]]);
  });

  it("deletes a page in the trash for good, with its subpages and their blocks, emptied", async () => {
    store = await LocalStore.openNamed(NAME);
    const garden = await createPage(store, SPACE, null);
    const beds = await createPage(store, SPACE, garden);
    const other = await createPage(store, SPACE, null);
    await renamePage(store, SPACE, beds, "Beds");
    await store.write(SPACE, "b1", "block", { page: beds, kind: "paragraph", content: [{ type: "text", text: "Hi" }] });
    await store.write(SPACE, "b2", "block", { page: other, kind: "paragraph", content: [] });
    await trashPage(store, SPACE, garden);

    await purgePage(store, SPACE, garden);

    expect((await listPages(store, SPACE)).map((page) => page.id)).toEqual([other]);
    expect((await store.get(SPACE, beds))?.fields).toMatchObject({ purged: true, title: "" });
    expect((await store.get(SPACE, "b1"))?.fields).toMatchObject({ deleted: true, content: null, props: {} });
    expect((await store.get(SPACE, "b2"))?.fields.deleted).toBeUndefined();
  });

  it("restores a subpage to the top when its parent is still in the trash", async () => {
    store = await LocalStore.openNamed(NAME);
    const a = await createPage(store, SPACE, null);
    const a1 = await createPage(store, SPACE, a);
    await renamePage(store, SPACE, a, "A");
    await renamePage(store, SPACE, a1, "A1");
    await trashPage(store, SPACE, a1);
    await trashPage(store, SPACE, a);

    await restorePage(store, SPACE, a1);

    expect(await tree()).toEqual(["A1"]);
  });

  it("shows pages whose parent hasn't synced at the top", () => {
    expect(shape(pageTree([page("A", "missing")]))).toEqual(["A"]);
  });

  it("breaks a cycle from concurrent moves the same way everywhere, at its lowest id", () => {
    // One device moved A into B while another moved B into A.
    const pages = [page("B", "A"), page("A", "B"), page("C", "B")];
    expect(effectiveParents(pages)).toEqual(
      new Map([
        ["A", null],
        ["B", "A"],
        ["C", "B"],
      ]),
    );
    expect(shape(pageTree(pages))).toEqual(shape(pageTree([...pages].reverse())));
    expect(shape(pageTree(pages))).toEqual([["A", [["B", ["C"]]]]]);
  });

  it("lists the pages that link to a page, outside the trash", async () => {
    store = await LocalStore.openNamed(NAME);
    const target = await createPage(store, SPACE, null);
    const a = await createPage(store, SPACE, null);
    const b = await createPage(store, SPACE, null);
    await renamePage(store, SPACE, a, "A");
    await renamePage(store, SPACE, b, "B");
    const link = { type: "pageLink", props: { page: target } };
    await store.write(SPACE, "block-b", "block", { page: b, content: [link], links: [target] });
    await store.write(SPACE, "block-a", "block", { page: a, content: [link], links: [target] });
    await store.write(SPACE, "block-a2", "block", { page: a, content: [link], links: [target] });
    await store.write(SPACE, "self", "block", { page: target, content: [link], links: [target] });

    expect((await linkingPages(store, SPACE, target)).map((page) => page.title)).toEqual(["A", "B"]);

    await trashPage(store, SPACE, b);
    await store.write(SPACE, "block-a", "block", { deleted: true });
    expect((await linkingPages(store, SPACE, target)).map((page) => page.title)).toEqual(["A"]);
    await store.write(SPACE, "block-a2", "block", { links: [] });
    expect(await linkingPages(store, SPACE, target)).toEqual([]);
  });

  it("lists a page's own subpages in their order, outside the trash, and none for a database", async () => {
    store = await LocalStore.openNamed(NAME);
    const parent = await createPage(store, SPACE, null);
    const b = await createPage(store, SPACE, parent);
    const a = await createPage(store, SPACE, parent);
    const below = await createPage(store, SPACE, a);
    const titles = async () => (await subpagesOf(store, SPACE, parent)).map((page) => page.title);
    await renamePage(store, SPACE, a, "A");
    await renamePage(store, SPACE, b, "B");
    await renamePage(store, SPACE, below, "Below A");
    expect(await titles()).toEqual(["B", "A"]);

    await movePage(store, SPACE, a, parent, null, b);
    expect(await titles()).toEqual(["A", "B"]);
    await trashPage(store, SPACE, b);
    expect(await titles()).toEqual(["A"]);

    await store.write(SPACE, parent, "page", { kind: "database" });
    expect(await titles()).toEqual([]);
  });

  it("gives a page an icon, and takes it away", async () => {
    store = await LocalStore.openNamed(NAME);
    const id = await createPage(store, SPACE, null);
    expect((await listPages(store, SPACE))[0]).toMatchObject({ icon: null });

    await setPageIcon(store, SPACE, id, "icon:rocket:violet");
    expect((await listPages(store, SPACE))[0]).toMatchObject({ icon: "icon:rocket:violet" });

    await setPageIcon(store, SPACE, id, null);
    expect((await listPages(store, SPACE))[0]).toMatchObject({ icon: null });
  });
});
