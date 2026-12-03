import { describe, expect, it } from "vitest";
import { isSafeServerUrl, parseServerUrl } from "./server-url";

describe("parseServerUrl", () => {
  it("takes the origin, with HTTPS unless it says otherwise", () => {
    expect(parseServerUrl("notes.example.ch")).toBe("https://notes.example.ch");
    expect(parseServerUrl(" https://notes.example.ch/login?x=1 ")).toBe("https://notes.example.ch");
    expect(parseServerUrl("http://localhost:8080")).toBe("http://localhost:8080");
    expect(parseServerUrl("HTTPS://Notes.Example.CH:8443/")).toBe("https://notes.example.ch:8443");
  });

  it("refuses anything that isn't an http or https server", () => {
    for (const value of [
      "",
      "   ",
      "ftp://example.ch",
      "file:///etc/passwd",
      "javascript:alert(1)",
      "https://",
      42,
      null,
    ]) {
      expect(parseServerUrl(value), String(value)).toBeNull();
    }
    expect(parseServerUrl("https://user:secret@example.ch")).toBeNull();
  });
});

describe("isSafeServerUrl", () => {
  it("takes any server by HTTPS", () => {
    expect(isSafeServerUrl("https://notes.example.ch")).toBe(true);
    expect(isSafeServerUrl("https://203.0.113.5:8443")).toBe(true);
  });

  it("takes plain http only on this computer or the local network", () => {
    for (const origin of [
      "http://localhost:8080",
      "http://sodeli.localhost",
      "http://127.0.0.1",
      "http://10.0.0.5",
      "http://172.16.1.1",
      "http://172.31.255.1",
      "http://192.168.1.20:8080",
      "http://169.254.3.4",
      "http://[::1]:8080",
      "http://[fd12:3456::1]",
      "http://[fe80::1]",
      "http://nas.local",
      "http://notes.home.arpa",
    ]) {
      expect(isSafeServerUrl(origin), origin).toBe(true);
    }
    for (const origin of [
      "http://notes.example.ch",
      "http://203.0.113.5",
      "http://172.32.0.1",
      "http://192.169.1.1",
      "http://[2001:db8::1]",
      "http://localhost.example.ch",
      "http://local",
    ]) {
      expect(isSafeServerUrl(origin), origin).toBe(false);
    }
  });
});
