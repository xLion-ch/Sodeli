import "fake-indexeddb/auto";
import { afterEach, describe, expect, it } from "vitest";
import { deleteDatabase } from "./db";
import { createPage, renamePage, trashPage } from "./pages";
import { blockText, normalize, searchPages } from "./search";
import { LocalStore } from "./store";

const NAME = "sodeli-search-test";
let store: LocalStore;

afterEach(async () => {
  store?.close();
  await deleteDatabase(NAME);
});

async function page(space: string, title: string, ...texts: string[]): Promise<string> {
  const id = await createPage(store, space, null);
  await renamePage(store, space, id, title);
  for (const [index, text] of texts.entries()) {
    await store.write(space, `${id}-${index}`, "block", {
      page: id,
      content: [{ type: "text", text, styles: {} }],
    });
  }
  return id;
}

async function titles(query: string, spaces = ["a", "b"]): Promise<string[]> {
  return (await searchPages(store, spaces, query)).map((result) => result.page.title);
}

describe("blockText", () => {
  it("has a formula's LaTeX and a table's cells", () => {
    expect(
      blockText([
        { type: "text", text: "Area ", styles: {} },
        { type: "inlineMath", props: { latex: "\\pi r^2" } },
      ]),
    ).toBe("Area \\pi r^2");
    expect(
      blockText({ type: "tableContent", rows: [{ cells: [[{ type: "text", text: "A", styles: {} }], []] }] }),
    ).toBe("A ");
  });
});

describe("search", () => {
  it("finds pages by every word, in their titles and text, in every space, titles first", async () => {
    store = await LocalStore.openNamed(NAME);
    await page("a", "Recipes", "Soup with leeks", "Bread");
    await page("b", "Soup", "Tomato");
    await page("a", "Travel", "Rome in spring");

    expect(await titles("soup")).toEqual(["Soup", "Recipes"]);
    expect(await titles("soup leeks")).toEqual(["Recipes"]);
    expect(await titles("rome spring")).toEqual(["Travel"]);
    expect(await titles("nowhere")).toEqual([]);
    expect(await titles("   ")).toEqual([]);
    expect(await titles("soup", ["a"])).toEqual(["Recipes"]);
  });

  it("ignores case and accents", async () => {
    store = await LocalStore.openNamed(NAME);
    await page("a", "Desserts", "Crème Brûlée for Zoë");

    expect(await titles("creme BRULEE")).toEqual(["Desserts"]);
    expect(await titles("zoe")).toEqual(["Desserts"]);
    expect(normalize("Straße Àà")).toBe("straße aa");
  });

  it("shows the text around the first word found", async () => {
    store = await LocalStore.openNamed(NAME);
    const long = `${"Lorem ipsum dolor sit amet. ".repeat(4)}The secret ingredient is love. ${"More text. ".repeat(20)}`;
    await page("a", "Notes", "Nothing here", long);

    const [result] = await searchPages(store, ["a"], "secret");
    expect(result!.snippet).toMatch(/^….*The secret ingredient is love\..*…$/);
    const [byTitle] = await searchPages(store, ["a"], "notes");
    expect(byTitle!.snippet).toBeNull();
  });

  it("leaves out pages in the trash and deleted blocks", async () => {
    store = await LocalStore.openNamed(NAME);
    const trashed = await page("a", "Old", "Forgotten");
    await page("a", "Kept", "Deleted text");
    await trashPage(store, "a", trashed);
    const [kept] = (await store.list("a", "block")).filter((block) => block.fields.page !== trashed);
    await store.write("a", kept!.id, "block", { deleted: true });

    expect(await titles("forgotten")).toEqual([]);
    expect(await titles("old")).toEqual([]);
    expect(await titles("deleted")).toEqual([]);
  });

  it("reads the text of a block's content, links included", () => {
    expect(
      blockText([
        { type: "text", text: "See ", styles: {} },
        { type: "link", href: "https://example.com", content: [{ type: "text", text: "the site", styles: {} }] },
        { type: "pageLink", props: { page: "p" } },
      ]),
    ).toBe("See the site");
    expect(blockText(undefined)).toBe("");
  });
});
