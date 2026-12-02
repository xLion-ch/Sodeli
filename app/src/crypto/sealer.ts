import type { WireChange } from "../api/client";
import type { OutboxEntry, StoredRecord, StoredSpace } from "../store/db";
import { isPlainValue } from "../store/derived";
import { blockText } from "../store/search";
import type { LocalStore } from "../store/store";
import { aadReminder, type Keys, sealValue } from "./cipher";
import { sealFields } from "./records";

/** At most this many characters of a task's text, and of its page's title, in its reminder, as the server's. */
const REMINDER_MAX = 200;

/** The space is encrypted, but this device has no key: nothing of it can be pushed. */
export class KeyMissing extends Error {}

/**
 * What leaves the device for an encrypted space, as it leaves: whether a record is sealed, which a
 * space's is unless its page (or database) is `plain`, decided as it's pushed, from the records as they are then; and
 * the change as it goes, its sealed fields sealed, with its reminder's text sealed for the devices to show. Pages
 * looked up are remembered for the one push or upload it's made for.
 */
export class Sealer {
  private readonly records = new Map<string, StoredRecord | undefined>();
  private readonly store: LocalStore;
  readonly keys: Keys | null;

  constructor(store: LocalStore, keys: Keys | null) {
    this.store = store;
    this.keys = keys;
  }

  /** Whether the record is sealed on the server: its space is encrypted, and it isn't in a plain page. */
  async isSealed(space: StoredSpace, type: string, record: string): Promise<boolean> {
    if (space.encrypted !== true) return false;
    const own = await this.get(space.id, record);
    switch (type) {
      case "page":
        return !isPlainValue(own?.fields.plain);
      case "block":
        return !(await this.isPlainPage(space.id, own?.fields.page));
      case "property":
      case "view":
      case "calendar":
        return !(await this.isPlainPage(space.id, own?.fields.database));
      default:
        return true;
    }
  }

  /** Whether a page is plain: shared by link, or a calendar's database. */
  async isPlainPage(space: string, page: unknown): Promise<boolean> {
    return typeof page === "string" && isPlainValue((await this.get(space, page))?.fields.plain);
  }

  /** A change as it goes to the server: sealed where its record is. Throws KeyMissing without the key. */
  async toWire(space: StoredSpace, { id, record, type, set, hlc }: OutboxEntry): Promise<WireChange> {
    if (!(await this.isSealed(space, type, record))) return { id, record, type, set, hlc };
    if (this.keys === null) throw new KeyMissing();
    const reminder = await this.reminderText(space.id, record, type, set);
    const sealed = await sealFields(this.keys.records, space.id, record, type, set);
    return { id, record, type, set: reminder === undefined ? sealed : { ...sealed, remindText: reminder }, hlc };
  }

  /** Whether a file is plain on the server: its space isn't encrypted, or a plain record uses it. */
  async isPlainFile(space: StoredSpace, file: string): Promise<boolean> {
    if (space.encrypted !== true) return true;
    for (const record of await this.store.usingFile(file)) {
      if (record.space === space.id && !(await this.isSealed(space, record.type, record.id))) return true;
    }
    return false;
  }

  /**
   * A task's reminder text, sealed with the reminders key, as a change that may change it goes: {title, body}, as the
   * server would send it in plaintext. Null once it reminds of nothing; undefined when the change doesn't touch it.
   */
  private async reminderText(
    space: string,
    record: string,
    type: string,
    set: Record<string, unknown>,
  ): Promise<string | null | undefined> {
    const touches =
      type === "block" ? ["remindAt", "content", "kind", "props"] : type === "page" ? ["remindAt", "title"] : [];
    if (!touches.some((field) => field in set)) return undefined;
    const current = await this.get(space, record);
    if (typeof current?.fields.remindAt !== "number") return "remindAt" in set ? null : undefined;
    let message: { title: string; body: string };
    if (type === "block") {
      const page = await this.get(space, current.fields.page as string);
      message = { title: clip(blockText(current.fields.content)), body: clip(titleOf(page)) };
    } else {
      message = { title: clip(titleOf(current)), body: "" };
    }
    return sealValue(this.keys!.reminders, message, aadReminder(space, record));
  }

  private async get(space: string, id: string): Promise<StoredRecord | undefined> {
    const key = `${space}/${id}`;
    if (!this.records.has(key)) this.records.set(key, await this.store.get(space, id));
    return this.records.get(key);
  }
}

function titleOf(page: StoredRecord | undefined): string {
  return typeof page?.fields.title === "string" ? page.fields.title : "";
}

function clip(text: string): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return [...flat].slice(0, REMINDER_MAX).join("");
}
