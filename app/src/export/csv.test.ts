import { describe, expect, it } from "vitest";
import { toCsv } from "./csv";

describe("toCsv", () => {
  it("quotes what needs it, with CRLF lines and a byte order mark", () => {
    expect(
      toCsv([
        ["Name", "Note"],
        ["Tulips", 'Red, "early"'],
        ["Roses", "a\nb"],
      ]),
    ).toBe('﻿Name,Note\r\nTulips,"Red, ""early"""\r\nRoses,"a\nb"\r\n');
  });
});
