import { describe, expect, it } from "vitest";
import raw from "../../../server/tests/fixtures/calendar-titles.json?raw";
import { parseTitle, renderTitle, type TitlePart, type TitleProperty } from "./calendarTitle";

/** The cases the server's Title.php is tested on too. */
const fixtures = JSON.parse(raw) as {
  properties: TitleProperty[];
  renders: { template: TitlePart[]; title: string; cells: Record<string, unknown>; summary: string }[];
  parses: { template: TitlePart[]; summary: string; title?: string; cells: Record<string, unknown> }[];
};

describe("calendar titles", () => {
  it.each(fixtures.renders)("renders $summary", ({ template, title, cells, summary }) => {
    expect(renderTitle(template, title, cells, fixtures.properties)).toBe(summary);
  });

  it.each(fixtures.parses)("parses $summary", ({ template, summary, title, cells }) => {
    expect(parseTitle(template, summary, fixtures.properties)).toEqual(
      title === undefined ? { cells } : { title, cells },
    );
  });
});
