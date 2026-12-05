import { describe, expect, it } from "vitest";
import { sharedPage } from "./shared";

describe("sharedPage", () => {
  it("takes the title shared, the text a paragraph a line, and the link after it", () => {
    const { title, blocks } = sharedPage({
      title: "Plums",
      text: "Ripe in August\nPick early",
      url: "https://example.com/plums",
    });
    expect(title).toBe("Plums");
    expect(blocks.map((block) => block.content)).toEqual([
      [{ type: "text", text: "Ripe in August", styles: {} }],
      [{ type: "text", text: "Pick early", styles: {} }],
      [
        {
          type: "link",
          href: "https://example.com/plums",
          content: [{ type: "text", text: "https://example.com/plums", styles: {} }],
        },
      ],
    ]);
  });

  it("names the page by the text's first line, else the link's host, and doesn't repeat a link in the text", () => {
    expect(sharedPage({ text: "https://example.com/a\nA recipe" }).title).toBe("A recipe");
    const shared = sharedPage({ text: "https://example.com/a", url: "https://example.com/a" });
    expect(shared.title).toBe("example.com");
    expect(shared.blocks).toHaveLength(1);
    expect(sharedPage({}).title).toBe("");
  });
});
