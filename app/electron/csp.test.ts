import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { contentSecurityPolicy } from "./csp";

// The same page as server/tests/UiTest.php, so the two policies stay alike.
const PAGE =
  '<!doctype html><html><head><script type="module" crossorigin>console.log("<\\/script>")</script>' +
  '</head><body><div id="root"></div></body></html>';

describe("contentSecurityPolicy", () => {
  it("allows only the inline script, by its hash", () => {
    const hash = createHash("sha256").update('console.log("<\\/script>")').digest("base64");
    const policy = contentSecurityPolicy(PAGE);

    expect(policy).toContain(`script-src 'sha256-${hash}';`);
    expect(policy).not.toContain("unsafe-eval");
    // Files in pages, which the app shows from blob: URLs.
    expect(policy).toContain("img-src 'self' data: blob:;");
    expect(policy).toContain("media-src 'self' blob:;");
  });

  it("allows no script on a page without one", () => {
    expect(contentSecurityPolicy("<p>hi</p>")).toContain("script-src 'none';");
  });
});
