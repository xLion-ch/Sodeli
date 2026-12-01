import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { TrashedFile } from "../api/client";
import { loadBlocks, toDocument } from "./blocks";
import { deleteDatabase } from "./db";
import { fileUrl } from "./files";
import { restoreFile, restoreFileToPage } from "./fileRestore";
import { getPage } from "./pages";
import { LocalStore } from "./store";

const NAME = "sodeli-file-restore-test";
const SPACE = "personal";
const FILE = "AbCdEfGhIjKlMnOpQrStUv";
let store: LocalStore;

beforeEach(async () => {
  store = await LocalStore.openNamed(NAME);
});

afterEach(async () => {
  store.close();
  await deleteDatabase(NAME);
});

function trashed(record: string | null, recordType: string | null, type = "image/png"): TrashedFile {
  return {
    space: SPACE,
    id: FILE,
    name: "beach.png",
    type,
    size: 3,
    trashedAt: "2026-11-01T10:00:00Z",
    deletesAt: "2026-12-01T10:00:00Z",
    record,
    recordType,
  };
}

describe("restoreFile", () => {
  it("brings back the block that last held the file, with it", async () => {
    await store.write(SPACE, "p", "page", { title: "Holidays" });
    await store.write(SPACE, "b1", "block", {
      page: "p",
      position: "V",
      kind: "image",
      props: { url: fileUrl(FILE), name: "beach.png", caption: "Sunset" },
      deleted: true,
    });

    expect(await restoreFile(store, trashed("b1", "block"))).toBe("p");

    expect(toDocument(await loadBlocks(store, SPACE, "p"))).toMatchObject([
      { id: "b1", type: "image", props: { url: fileUrl(FILE), name: "beach.png", caption: "Sunset" } },
    ]);
    expect(await store.pending()).toBe(3);
  });

  it("puts the file back into a block that holds another one since", async () => {
    await store.write(SPACE, "b1", "block", {
      page: "p",
      position: "V",
      kind: "image",
      props: { url: fileUrl("ZZZZZZZZZZZZZZZZZZZZZZ"), name: "other.png" },
    });

    await restoreFile(store, trashed("b1", "block"));

    expect((await store.get(SPACE, "b1"))?.fields.props).toEqual({ url: fileUrl(FILE), name: "beach.png" });
  });

  it("puts a page's former cover at the page's end, since pages no longer show covers", async () => {
    await store.write(SPACE, "p", "page", { title: "Garden", cover: "sunset" });

    expect(await restoreFile(store, trashed("p", "page"))).toBe("p");

    expect((await getPage(store, SPACE, "p"))?.cover).toBe("sunset");
    const blocks = [...(await loadBlocks(store, SPACE, "p")).values()];
    expect(blocks.map((block) => block.props)).toEqual([{ url: fileUrl(FILE), name: "beach.png" }]);
  });

  it("puts a file back into a database row's image or file cell", async () => {
    await store.write(SPACE, "db", "page", { title: "Plants", kind: "database" });
    await store.write(SPACE, "photos", "property", { database: "db", type: "image", name: "Photos", position: "V" });
    await store.write(SPACE, "docs", "property", { database: "db", type: "file", name: "Docs", position: "W" });
    const other = { url: fileUrl("ZyXwVuTsRqPoNmLkJiHgFe"), name: "rose.png" };
    await store.write(SPACE, "row", "page", { parent: "db", title: "Tulips", v_photos: [other] });

    expect(await restoreFile(store, trashed("row", "page"))).toBe("row");
    expect(await restoreFile(store, trashed("row", "page", "application/pdf"))).toBe("row");

    const row = await store.get(SPACE, "row");
    expect(row?.fields.v_photos).toEqual([other, { url: fileUrl(FILE), name: "beach.png" }]);
    expect(row?.fields.v_docs).toEqual([{ url: fileUrl(FILE), name: "beach.png" }]);
    expect(row?.fields.cover).toBeUndefined();
  });

  it("answers null for a file known nowhere here, which then goes at the end of a page", async () => {
    await store.write(SPACE, "p", "page", { title: "Notes" });
    await store.write(SPACE, "b1", "block", { page: "p", position: "V", kind: "paragraph", props: {} });

    expect(await restoreFile(store, trashed(null, null, "application/pdf"))).toBeNull();
    expect(await restoreFile(store, trashed("gone", "block"))).toBeNull();
    expect(await restoreFileToPage(store, trashed(null, null, "application/pdf"), "p")).toBe("p");

    expect(toDocument(await loadBlocks(store, SPACE, "p"))).toMatchObject([
      { id: "b1", type: "paragraph" },
      { type: "file", props: { url: fileUrl(FILE), name: "beach.png" } },
    ]);
  });
});
