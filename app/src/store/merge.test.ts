import { describe, expect, it } from "vitest";
import type { StoredRecord } from "./db";
import { format } from "./hlc";
import { apply, type Change } from "./merge";

const stamp = (wall: number, node = "aaaaaaaaaaaaaaaa") => format({ wall, counter: 0, node });

function change(wall: number, set: Record<string, unknown>, node?: string): Change {
  return { id: `c${wall}`, space: "s", record: "r", type: "block", set, hlc: stamp(wall, node) };
}

function applyAll(changes: Change[]): StoredRecord | undefined {
  let record: StoredRecord | undefined;
  for (const c of changes) record = apply(record, c) ?? record;
  return record;
}

describe("apply", () => {
  it("creates a record from its first change", () => {
    expect(apply(undefined, change(1, { text: "Hi" }))).toEqual({
      id: "r",
      space: "s",
      type: "block",
      fields: { text: "Hi" },
      stamps: { text: stamp(1) },
    });
  });

  it("lets the latest change win per field, whatever order they arrive in", () => {
    const changes = [change(1, { text: "a", position: "V" }), change(3, { text: "c" }), change(2, { position: "k" })];
    const expected = { text: "c", position: "k" };

    expect(applyAll(changes)?.fields).toEqual(expected);
    expect(applyAll([...changes].reverse())?.fields).toEqual(expected);
    expect(applyAll([changes[1]!, changes[0]!, changes[2]!])?.fields).toEqual(expected);
  });

  it("is idempotent", () => {
    const first = apply(undefined, change(1, { text: "a" }))!;

    expect(apply(first, change(1, { text: "a" }))).toBeNull();
  });

  it("breaks ties within a millisecond by node, the same everywhere", () => {
    const a = change(1, { text: "from a" }, "aaaaaaaaaaaaaaaa");
    const b = change(1, { text: "from b" }, "bbbbbbbbbbbbbbbb");

    expect(applyAll([a, b])?.fields.text).toBe("from b");
    expect(applyAll([b, a])?.fields.text).toBe("from b");
  });

  it("merges a delete like any field", () => {
    expect(applyAll([change(2, { deleted: true }), change(1, { text: "edited before" })])?.fields).toEqual({
      deleted: true,
      text: "edited before",
    });
  });
});
