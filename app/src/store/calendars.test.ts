import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { calendarAddress, createCalendar, listCalendars, updateCalendar } from "./calendars";
import { addProperty, createDatabase } from "./databases";
import { deleteDatabase } from "./db";
import { purgePage, trashPage } from "./pages";
import { LocalStore } from "./store";

const NAME = "sodeli-calendars-test";
const SPACE = "space";
let store: LocalStore;

beforeEach(async () => {
  store = await LocalStore.openNamed(NAME);
});

afterEach(async () => {
  store.close();
  await deleteDatabase(NAME);
});

describe("calendars", () => {
  it("are a database's, in order, with their settings", async () => {
    const database = await createDatabase(store, SPACE, null);
    const due = await addProperty(store, SPACE, database, "Due", "date");
    const first = await createCalendar(store, SPACE, database, "Tasks", due);
    const second = await createCalendar(store, SPACE, database, "Done", due);
    await updateCalendar(store, SPACE, second, {
      filters: [{ column: "title", op: "contains", value: "x" }],
      title: ["[", { column: "title" }, "]"],
      values: { [due]: null },
      color: "red",
    });

    const calendars = await listCalendars(store, SPACE, database);

    expect(calendars.map((calendar) => calendar.id)).toEqual([first, second]);
    expect(calendars[0]).toMatchObject({ name: "Tasks", date: due, filters: [], title: [], values: {} });
    expect(calendars[1]).toMatchObject({
      filters: [{ column: "title", op: "contains", value: "x" }],
      title: ["[", { column: "title" }, "]"],
      color: "red",
    });
    expect(calendars[0]!.color).not.toBe(calendars[1]!.color);
  });

  it("go into the trash, and with their database when it's deleted for good", async () => {
    const database = await createDatabase(store, SPACE, null);
    const kept = await createCalendar(store, SPACE, database, "Kept", null);
    const deleted = await createCalendar(store, SPACE, database, "Deleted", null);
    await updateCalendar(store, SPACE, deleted, { deleted: true });
    expect((await listCalendars(store, SPACE, database)).map((calendar) => calendar.id)).toEqual([kept]);

    await trashPage(store, SPACE, database);
    await purgePage(store, SPACE, database);

    expect((await store.get(SPACE, kept))?.fields.deleted).toBe(true);
  });

  it("have an address of their own", () => {
    expect(calendarAddress("https://sodeli.example/", { space: "s", id: "c" })).toBe(
      "https://sodeli.example/caldav/calendars/s.c/",
    );
  });
});
