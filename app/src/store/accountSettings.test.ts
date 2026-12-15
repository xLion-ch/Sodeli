import "fake-indexeddb/auto";
import { afterEach, expect, it } from "vitest";
import { changeAccountSettings, loadAccountSettings } from "./accountSettings";
import { deleteDatabase } from "./db";
import { LocalStore } from "./store";

const NAME = "sodeli-account-settings-test";
const PERSONAL = "personal-space-id-0000";
let store: LocalStore;

afterEach(async () => {
  store?.close();
  await deleteDatabase(NAME);
});

it("keeps the account's language, apart from the one its emails are written in", async () => {
  store = await LocalStore.openNamed(NAME);
  await store.updateSpaces([{ id: PERSONAL, role: "owner", personal: true }]);
  // A device's own language, as turning email reminders on writes it, is no choice.
  await changeAccountSettings(store, { emailReminders: true, language: "de" });
  expect((await loadAccountSettings(store)).appLanguage).toBeNull();

  await changeAccountSettings(store, { appLanguage: "it", language: "it" });
  expect((await loadAccountSettings(store)).appLanguage).toBe("it");
  await changeAccountSettings(store, { appLanguage: null, language: "en" });
  expect((await loadAccountSettings(store)).appLanguage).toBeNull();
});
