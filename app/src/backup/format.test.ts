import { describe, expect, it } from "vitest";
import { zip } from "../export/zip";
import { MANIFEST, readBackup } from "./format";

const decode = (data: Uint8Array | undefined) => (data ? new TextDecoder().decode(data) : undefined);

describe("readBackup", () => {
  it("reads a backup at the ZIP's top", async () => {
    const files = await readBackup(
      zip([
        { path: MANIFEST, content: "{}" },
        { path: "tables/users.json", content: "[]" },
      ]),
    );
    expect([...files.keys()]).toEqual([MANIFEST, "tables/users.json"]);
  });

  it("reads the backup in a zipped folder, such as a synced copy of the nightly one", async () => {
    const files = await readBackup(
      zip([
        { path: `Sodeli backup/${MANIFEST}`, content: "{}" },
        { path: "Sodeli backup/tables/users.json", content: "[]" },
        { path: "Sodeli backup/files/space/file", content: "the tent" },
        { path: "__MACOSX/Sodeli backup/._sodeli-backup.json", content: "" },
      ]),
    );
    expect([...files.keys()]).toEqual([MANIFEST, "tables/users.json", "files/space/file"]);
    expect(decode(files.get("files/space/file"))).toBe("the tent");
  });
});
