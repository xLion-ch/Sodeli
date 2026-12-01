import "fake-indexeddb/auto";
import { afterEach, describe, expect, it } from "vitest";
import { addProperty, addRow, createDatabase, newOption, updateProperty } from "../store/databases";
import { deleteDatabase } from "../store/db";
import { FakeServer } from "../store/fakeServer";
import { addFile, fileUrl, localFile } from "../store/files";
import { createPage, renamePage, trashPage } from "../store/pages";
import { LocalStore } from "../store/store";
import { exportEverything, exportPage } from "./exportPages";

const NAME = "sodeli-export-test";
const TEXTS = { untitled: "Untitled", everything: "Sodeli" };
let store: LocalStore;

afterEach(async () => {
  store.close();
  await deleteDatabase(NAME);
});

async function page(space: string, parent: string | null, title: string, text?: string): Promise<string> {
  const id = await createPage(store, space, parent);
  await renamePage(store, space, id, title);
  if (text) {
    await store.write(space, `${id}-b`, "block", {
      page: id,
      position: "V",
      kind: "paragraph",
      props: {},
      content: [{ type: "text", text, styles: {} }],
    });
  }
  return id;
}

/** The names in a ZIP, from its central directory. */
function names(data: Uint8Array): string[] {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const end = data.length - 22;
  let at = view.getUint32(end + 16, true);
  const found = [];
  for (let i = 0; i < view.getUint16(end + 10, true); i++) {
    const length = view.getUint16(at + 28, true);
    found.push(new TextDecoder().decode(data.subarray(at + 46, at + 46 + length)));
    at += 46 + length;
  }
  return found;
}

describe("exportPage", () => {
  it("exports one page as a .md file, from the store alone", async () => {
    store = await LocalStore.openNamed(NAME);
    const id = await page("a", null, "Recipes", "Soup");
    await page("a", id, "Sub");

    const file = await exportPage(store, "a", id, false, TEXTS);

    expect(file?.name).toBe("Recipes.md");
    expect(file?.type).toBe("text/markdown");
    expect(new TextDecoder().decode(file!.data)).toBe("# Recipes\n\nSoup\n");
  });

  it("exports a page with its subpages as a ZIP, leaving out the trash", async () => {
    store = await LocalStore.openNamed(NAME);
    const id = await page("a", null, "Recipes");
    await page("a", id, "Soup");
    await trashPage(store, "a", await page("a", id, "Old"));

    const zip = await exportPage(store, "a", id, true, TEXTS);

    expect(zip?.name).toBe("Recipes.zip");
    expect(names(zip!.data)).toEqual(["Recipes/Recipes.md", "Recipes/Soup.md"]);
    expect(await exportPage(store, "a", "missing", true, TEXTS)).toBeNull();
  });

  it("exports a database's rows as a table and as CSV, and each row as a page with its properties", async () => {
    store = await LocalStore.openNamed(NAME);
    const database = await createDatabase(store, "a", null);
    await renamePage(store, "a", database, "Tasks");
    const status = await addProperty(store, "a", database, "Status", "select");
    const doing = newOption("Doing", []);
    await updateProperty(store, "a", status, { options: [doing] });
    const done = await addProperty(store, "a", database, "Done", "checkbox");
    const due = await addProperty(store, "a", database, "Due", "date");
    const tulips = await addRow(store, "a", database, {
      [status]: doing.id,
      [done]: true,
      [due]: { start: "2026-11-30", end: "2026-12-02" },
    });
    await renamePage(store, "a", tulips, "Plant | tulips");
    await addRow(store, "a", database);

    const zip = await exportPage(store, "a", database, true, { ...TEXTS, locale: "en-GB" });

    expect(names(zip!.data)).toEqual([
      "Tasks/Tasks.md",
      "Tasks/Tasks.csv",
      "Tasks/Plant - tulips.md",
      "Tasks/Untitled.md",
    ]);
    const text = new TextDecoder().decode(zip!.data);
    expect(text).toContain(
      [
        "# Tasks",
        "",
        "| Name | Status | Done | Due |",
        "| --- | --- | --- | --- |",
        "| [Plant \\| tulips](Plant%20-%20tulips.md) | Doing | ✓ | 30 Nov 2026 → 2 Dec 2026 |",
        "| [Untitled](Untitled.md) |  |  |  |",
      ].join("\n"),
    );
    expect(text).toContain(
      "\uFEFFName,Status,Done,Due\r\nPlant | tulips,Doing,true,2026-11-30/2026-12-02\r\nUntitled,,false,\r\n",
    );
    expect(text).toContain(
      "# Plant \\| tulips\n\n- **Status:** Doing\n- **Done:** ✓\n- **Due:** 30 Nov 2026 → 2 Dec 2026\n",
    );
  });

  it("writes a page's files beside it, fetching those not on the device, and keeping them", async () => {
    store = await LocalStore.openNamed(NAME);
    const id = await page("a", null, "Trip");
    const here = await addFile(store, "a", new Blob(["png"], { type: "image/png" }), "beach.png");
    const there = "ThereThereThereThere12";
    const nowhere = "NowhereNowhereNowhere1";
    const server = new FakeServer("a");
    server.files.set(`a/${there}`, { name: "minutes.pdf", type: "application/pdf", blob: new Blob(["pdf"]) });
    for (const [block, kind, file, name] of [
      ["b1", "image", here, "beach.png"],
      ["b2", "file", there, "minutes.pdf"],
      ["b3", "file", nowhere, "lost.pdf"],
    ]) {
      await store.write("a", block!, "block", {
        page: id,
        position: block === "b1" ? "V" : block === "b2" ? "W" : "X",
        kind,
        props: { url: fileUrl(file!), name },
      });
    }

    const zip = await exportPage(store, "a", id, false, TEXTS, server);

    expect(zip?.name).toBe("Trip.zip");
    expect(names(zip!.data)).toEqual(["Trip.md", "beach.png", "minutes.pdf"]);
    expect(await localFile(store, "a", there)).toMatchObject({ name: "minutes.pdf", type: "application/pdf" });
  });

  it("exports every space as a folder of its own", async () => {
    store = await LocalStore.openNamed(NAME);
    await page("a", null, "Home");
    await page("b", null, "Work");

    const all = await exportEverything(
      store,
      [
        { id: "a", name: "Personal" },
        { id: "b", name: "Personal" },
      ],
      TEXTS,
    );

    expect(all.name).toBe("Sodeli.zip");
    expect(names(all.data)).toEqual(["Personal/Home.md", "Personal (2)/Work.md"]);
  });
});
