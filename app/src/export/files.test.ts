import { describe, expect, it } from "vitest";
import type { Snapshot } from "../store/versions";
import type { EditorBlock } from "../store/blocks";
import { type ExportNode, exportFiles, planPaths, relativePath, safeFileName, safeName } from "./files";

function node(id: string, title: string, children: ExportNode[] = []): ExportNode {
  return { id, title, children };
}

describe("export files", () => {
  it("makes titles names every system takes", () => {
    expect(safeName('Notes: "a/b" <c>?')).toBe("Notes- -a-b- -c--");
    expect(safeName("  Trailing dots...  ")).toBe("Trailing dots");
    expect(safeName("CON")).toBe("CON_");
    expect(safeName("nul.txt")).toBe("nul.txt_");
    expect(safeName("")).toBe("Untitled");
    expect(safeName("..")).toBe("Untitled");
    expect(safeName("x".repeat(200))).toHaveLength(80);
    expect(safeName("Café")).toBe("Café");
  });

  it("puts a page with subpages in a folder with its own file, and keeps names unique whatever their case", () => {
    const paths = planPaths([
      node("r", "Recipes", [node("s", "Soup"), node("s2", "soup"), node("rr", "Recipes")]),
      node("t", "Travel"),
      node("t2", "TRAVEL"),
      node("u", ""),
    ]);

    expect(Object.fromEntries(paths)).toEqual({
      r: "Recipes/Recipes.md",
      s: "Recipes/Soup.md",
      s2: "Recipes/soup (2).md",
      rr: "Recipes/Recipes (2).md",
      t: "Travel.md",
      t2: "TRAVEL (2).md",
      u: "Untitled.md",
    });
    expect(planPaths([node("a", "A")], "Space").get("a")).toBe("Space/A.md");
  });

  it("links pages by relative paths, and keeps only the title of a page left out", () => {
    expect(relativePath("A/A.md", "A/B.md")).toBe("B.md");
    expect(relativePath("A/B/C.md", "D.md")).toBe("../../D.md");
    expect(relativePath("D.md", "A/My page.md")).toBe("A/My%20page.md");

    const snapshot = (title: string, linkTo: string): Snapshot => ({
      title,
      icon: null,
      cover: null,
      blocks: [
        {
          id: "b",
          type: "paragraph",
          props: {},
          content: [{ type: "pageLink", props: { page: linkTo } }],
          children: [],
        },
      ],
    });
    const { files } = exportFiles(
      [node("a", "Home", [node("b", "Sub page")]), node("c", "Other")],
      new Map([
        ["a", snapshot("Home", "b")],
        ["b", snapshot("Sub page", "c")],
        ["c", snapshot("Other", "elsewhere")],
      ]),
      (page) => ({ a: "Home", b: "Sub page", c: "Other" })[page] ?? "Not exported",
    );

    expect(files).toEqual([
      { path: "Home/Home.md", content: "# Home\n\n[Sub page](Sub%20page.md)\n" },
      { path: "Home/Sub page.md", content: "# Sub page\n\n[Other](../Other.md)\n" },
      { path: "Other.md", content: "# Other\n\nNot exported\n" },
    ]);
  });

  it("puts a page's files beside it, once per folder, under names unique there, and links them", () => {
    const url = (id: string) => `sodeli-file:${id.padEnd(22, "x")}`;
    const image = (file: string, name: string): EditorBlock => ({
      id: file,
      type: "image",
      props: { url: url(file), name, caption: "" },
      children: [],
    });
    const page = (title: string, blocks: EditorBlock[], cover: string | null = null): Snapshot => ({
      title,
      icon: null,
      cover,
      blocks,
    });
    const { files, attachments } = exportFiles(
      // "beach.png" the subpage is "beach.png.md": "Beach.png" the image is free.
      [node("a", "Trip", [node("b", "Beach"), node("c", "beach.png")])],
      new Map([
        // A cover from before covers went, which the export leaves out.
        ["a", page("Trip", [image("one", "Beach.png"), image("two", "beach.png")], url("cov"))],
        ["b", page("Beach", [image("one", "Beach.png")])],
        ["c", page("beach.png", [{ ...image("three", "a:b?.png"), type: "file" }])],
      ]),
      () => "",
      "",
      "Untitled",
      (file) => (file.startsWith("cov") ? "garden.jpg" : undefined),
    );

    expect(attachments).toEqual([
      { path: "Trip/Beach.png", file: "onexxxxxxxxxxxxxxxxxxx" },
      { path: "Trip/beach (2).png", file: "twoxxxxxxxxxxxxxxxxxxx" },
      { path: "Trip/a-b-.png", file: "threexxxxxxxxxxxxxxxxx" },
    ]);
    expect(files.map((file) => file.content)).toEqual([
      "# Trip\n\n![Beach.png](Beach.png)\n\n![beach.png](<beach%20(2).png>)\n",
      "# Beach\n\n![Beach.png](Beach.png)\n",
      "# beach.png\n\n[a:b?.png](a-b-.png)\n",
    ]);
  });

  it("keeps a file's extension when it makes its name safe", () => {
    expect(safeFileName("Report: final.pdf")).toBe("Report- final.pdf");
    expect(safeFileName("con.txt")).toBe("con_.txt");
    expect(safeFileName(".hidden")).toBe(".hidden");
    expect(safeFileName("")).toBe("file");
  });
});
