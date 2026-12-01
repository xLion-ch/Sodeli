import { describe, expect, it } from "vitest";
import { deviceName } from "./device";

describe("deviceName", () => {
  it("names the browser and its system", () => {
    const firefox = "Mozilla/5.0 (Macintosh; Intel Mac OS X 15.6; rv:150.0) Gecko/20100101 Firefox/150.0";
    const edge =
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/150.0.0.0 Safari/537.36 Edg/150.0.0.0";
    const safari =
      "Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Mobile/15E148 Safari/604.1";
    const chrome =
      "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/150.0.0.0 Safari/537.36";

    expect(deviceName(firefox)).toBe("Firefox · macOS");
    expect(deviceName(edge)).toBe("Edge · Windows");
    expect(deviceName(safari)).toBe("Safari · iOS");
    expect(deviceName(chrome)).toBe("Chrome · Linux");
    expect(deviceName("curl/8")).toBe("Browser");
  });

  it("names the desktop app by its platform", () => {
    expect(deviceName("… Electron/45.0.0 …", "darwin")).toBe("Sodeli · macOS");
    expect(deviceName("…", "win32")).toBe("Sodeli · Windows");
  });
});
