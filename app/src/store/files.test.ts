import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { onFileProblem } from "../editor/fileProblems";
import { EditorFiles, type FileEditor, shownType } from "../editor/files";
import { deleteDatabase } from "./db";
import { FakeServer } from "./fakeServer";
import { addFile, fileIdOf, fileProblem, fileUrl, localFile, missingImages, pendingFiles } from "./files";
import { LocalStore } from "./store";
import { keepServerConfig, loadServerConfig } from "./serverConfig";
import { fetchImages, pull, push, pushFiles } from "./sync";

const NAME = "sodeli-files-test";
const OTHER = "sodeli-files-test-other";
const SPACE = "personal";
let store: LocalStore;
let server: FakeServer;

beforeEach(async () => {
  store = await LocalStore.openNamed(NAME);
  server = new FakeServer(SPACE);
});

afterEach(async () => {
  store.close();
  await deleteDatabase(NAME);
  await deleteDatabase(OTHER);
});

function png(text = "image"): Blob {
  return new Blob([text], { type: "image/png" });
}

describe("files", () => {
  it("names a file by a URL of its own, and nothing else", () => {
    const id = "AbCdEfGhIjKlMnOpQrStUv";
    expect(fileIdOf(fileUrl(id))).toBe(id);
    expect(fileIdOf("https://example.com/a.png")).toBeNull();
    expect(fileIdOf("sodeli-file:../x")).toBeNull();
    expect(fileIdOf(undefined)).toBeNull();
  });

  it("keeps a file added here, and counts it as waiting, until it's uploaded once", async () => {
    const id = await addFile(store, SPACE, png("photo"), "Beach.png");

    expect(await localFile(store, SPACE, id)).toMatchObject({
      name: "Beach.png",
      type: "image/png",
      size: 5,
      pending: true,
    });
    expect(await store.pending()).toBe(1);

    expect((await pushFiles(store, server)).uploaded).toBe(1);
    expect((await pushFiles(store, server)).uploaded).toBe(0);

    expect(await store.pending()).toBe(0);
    expect((await localFile(store, SPACE, id))?.pending).toBe(false);
    const uploaded = server.files.get(`${SPACE}/${id}`);
    expect(uploaded).toMatchObject({ name: "Beach.png", type: "image/png" });
    expect(await uploaded!.blob.text()).toBe("photo");
  });

  it("keeps a file waiting while the server can't be reached", async () => {
    await addFile(store, SPACE, png(), "a.png");
    server.offline = true;

    await expect(pushFiles(store, server)).rejects.toThrow();

    expect(await pendingFiles(store)).toBe(1);
    server.offline = false;
    expect((await pushFiles(store, server)).uploaded).toBe(1);
  });

  it("stops sending a file the server refuses as too large, and keeps it here", async () => {
    const big = await addFile(store, SPACE, png("far too large"), "big.png");
    const small = await addFile(store, SPACE, png("ok"), "small.png");
    server.maxFileBytes = 5;

    expect((await pushFiles(store, server)).uploaded).toBe(1);

    expect(await localFile(store, SPACE, big)).toMatchObject({ pending: false, refused: "too-large" });
    expect(server.files.has(`${SPACE}/${small}`)).toBe(true);
    expect(await pendingFiles(store)).toBe(0);
  });
});

describe("limits", () => {
  it("tells a file too large, or more than there's room for, less what waits here, as the server last said", async () => {
    expect(await fileProblem(store, "a.png", 10 ** 9)).toBeNull();
    await keepServerConfig(store, { files: { blocks: ["image"], maxFileBytes: 100, room: 150 } });

    expect(await fileProblem(store, "big.png", 101)).toEqual({ kind: "too-large", name: "big.png", limit: 100 });
    expect(await fileProblem(store, "a.png", 100)).toBeNull();
    await addFile(store, SPACE, new Blob(["x".repeat(80)]), "waiting.png");
    expect(await fileProblem(store, "b.png", 80)).toEqual({ kind: "no-room", name: "b.png", room: 70 });
    expect(await fileProblem(store, "c.png", 70)).toBeNull();
  });

  it("keeps files waiting while the server has no room, without sending them in vain, and sends them once it has", async () => {
    await pull(store, server);
    // A moment apart, so that they're uploaded in this order.
    const later = () => new Promise((resolve) => setTimeout(resolve, 2));
    const first = await addFile(store, SPACE, png("12345"), "a.png");
    await later();
    const second = await addFile(store, SPACE, png("123"), "b.png");
    await later();
    const third = await addFile(store, SPACE, png("1"), "c.png");
    server.room = 4;
    let uploads = 0;
    const upload = server.uploadFile.bind(server);
    server.uploadFile = (...args) => (uploads++, upload(...args));

    // The first doesn't fit: the server says so, and nothing else is sent.
    expect(await pushFiles(store, server)).toEqual({ uploaded: 0, noRoom: 3 });
    expect(uploads).toBe(1);
    expect(await pendingFiles(store)).toBe(3);

    // As the sync last heard: the first is skipped, the others fit.
    await keepServerConfig(store, { files: { blocks: ["image"], maxFileBytes: null, room: 4 } });
    expect(await pushFiles(store, server)).toEqual({ uploaded: 2, noRoom: 1 });
    expect([...server.files.keys()].sort()).toEqual([`${SPACE}/${second}`, `${SPACE}/${third}`].sort());

    server.room = 100;
    await keepServerConfig(store, { files: { blocks: ["image"], maxFileBytes: null, room: 100 } });
    expect(await pushFiles(store, server)).toEqual({ uploaded: 1, noRoom: 0 });
    expect(server.files.has(`${SPACE}/${first}`)).toBe(true);
  });
});

describe("EditorFiles", () => {
  it("shows a file added here, and fetches one from another device once, then keeps it", async () => {
    const files = new EditorFiles(store, SPACE, server);
    const url = (await files.upload(new File(["photo"], "Beach.png", { type: "image/png" }))) as string;
    expect(fileIdOf(url)).not.toBeNull();
    expect(await files.resolve(url)).toMatch(/^blob:/);
    await pushFiles(store, server);

    const other = await LocalStore.openNamed(OTHER);
    try {
      const theirs = new EditorFiles(other, SPACE, server);
      const shown = await theirs.resolve(url);
      expect(shown).toMatch(/^blob:/);
      expect(await (await fetch(shown)).text()).toBe("photo");

      // Kept: it shows offline.
      server.offline = true;
      expect(await new EditorFiles(other, SPACE, server).resolve(url)).toMatch(/^blob:/);
      expect(await localFile(other, SPACE, fileIdOf(url)!)).toMatchObject({ type: "image/png", size: 5 });
    } finally {
      other.close();
      await deleteDatabase(OTHER);
    }
  });

  it("answers nothing for a file not here and not on the server, and asks again next time", async () => {
    const files = new EditorFiles(store, SPACE, server);
    const url = fileUrl("AbCdEfGhIjKlMnOpQrStUv");

    expect(await files.resolve(url)).toBe("");

    server.files.set(`${SPACE}/AbCdEfGhIjKlMnOpQrStUv`, { name: "x", type: "image/png", blob: png() });
    expect(await files.resolve(url)).toMatch(/^blob:/);
    expect(await files.resolve("https://example.com/a.png")).toBe("https://example.com/a.png");
  });

  it("keeps to the blocks the server offers: another becomes a file block, or goes when that isn't offered either", async () => {
    // "v" and "w" as a pasted video makes them, with its name; "m" from the slash menu, without one.
    const blocks = new Map([
      ["v", { type: "video", props: { url: "", name: "clip.mp4" } }],
      ["w", { type: "video", props: { url: "", name: "clip.mp4" } }],
      ["m", { type: "video", props: { url: "", name: "" } }],
      ["i", { type: "image", props: { url: "", name: "" } }],
    ]);
    const removed: string[] = [];
    const editor: FileEditor = {
      getBlock: (id) => blocks.get(id),
      removeBlocks: (ids) => removed.push(...ids),
    };
    const files = new EditorFiles(store, SPACE, server);
    files.attach(editor);
    const clip = () => new File(["clip"], "clip.mp4", { type: "video/mp4" });

    files.offer(["image", "file"]);
    expect(await files.upload(clip(), "i")).toMatch(/^sodeli-file:/);
    const asFile = (await files.upload(clip(), "v")) as { type: string; props: { url: string; name: string } };
    expect(asFile).toMatchObject({ type: "file", props: { name: "clip.mp4" } });
    expect(fileIdOf(asFile.props.url)).not.toBeNull();

    files.offer(["image"]);
    await expect(files.upload(clip(), "w")).rejects.toThrow();
    await expect(files.upload(clip(), "m")).rejects.toThrow();
    expect(removed).toEqual(["w"]);
    expect(await pendingFiles(store)).toBe(2);
  });

  it("refuses a file the server wouldn't take, and says why", async () => {
    await keepServerConfig(store, { files: { blocks: ["image"], maxFileBytes: 3, room: null } });
    const problems: unknown[] = [];
    const stop = onFileProblem((problem) => problems.push(problem));
    const files = new EditorFiles(store, SPACE, server);

    await expect(files.upload(new File(["four"], "big.png", { type: "image/png" }))).rejects.toThrow();
    stop();

    expect(problems).toEqual([{ kind: "too-large", name: "big.png", limit: 3 }]);
    expect(await pendingFiles(store)).toBe(0);
  });

  it("shows only images, video and audio as what they are", () => {
    expect(shownType("image/png")).toBe("image/png");
    expect(shownType("video/mp4")).toBe("video/mp4");
    expect(shownType("audio/mpeg")).toBe("audio/mpeg");
    expect(shownType("text/html")).toBe("application/octet-stream");
    expect(shownType("application/pdf")).toBe("application/octet-stream");
    expect(shownType("image/png; x=<script>")).toBe("application/octet-stream");
  });
});

describe("the server's config", () => {
  it("is the defaults until the sync brings the server's, which the device keeps", async () => {
    expect((await loadServerConfig(store)).files.blocks).toEqual(["image", "video", "audio", "file"]);

    server.serverConfig = { files: { blocks: ["file", "image", "table"] } };
    await pull(store, server);

    expect((await loadServerConfig(store)).files.blocks).toEqual(["image", "file"]);
    server.offline = true;
    await expect(pull(store, server)).rejects.toThrow();
    expect((await loadServerConfig(store)).files.blocks).toEqual(["image", "file"]);
  });
});

describe("fetchImages", () => {
  it("fetches the images of every page and image cell, but no other files, nor covers from before, and keeps them", async () => {
    const image = await addFile(store, SPACE, png("image"), "a.png");
    const cell = await addFile(store, SPACE, png("cell"), "e.png");
    const fileCell = await addFile(store, SPACE, png("file cell"), "f.png");
    const cover = await addFile(store, SPACE, png("cover"), "b.png");
    const attachment = await addFile(store, SPACE, new Blob(["pdf"], { type: "application/pdf" }), "c.pdf");
    const removed = await addFile(store, SPACE, png("gone"), "d.png");
    const block = (id: string, kind: string, file: string, deleted = false) =>
      store.write(SPACE, id, "block", { page: "p", position: "V", kind, props: { url: fileUrl(file) }, deleted });
    await store.write(SPACE, "p", "page", { title: "Album", cover: fileUrl(cover) });
    await block("b1", "image", image);
    await block("b2", "file", attachment);
    await block("b3", "image", removed, true);
    await store.write(SPACE, "photos", "property", { database: "db", type: "image", name: "Photos" });
    await store.write(SPACE, "docs", "property", { database: "db", type: "file", name: "Docs" });
    await store.write(SPACE, "row", "page", {
      parent: "db",
      title: "Tulips",
      v_photos: [{ url: fileUrl(cell), name: "e.png" }],
      v_docs: [{ url: fileUrl(fileCell), name: "f.png" }],
    });
    await push(store, server);
    await pushFiles(store, server);

    const other = await LocalStore.openNamed(OTHER);
    try {
      await pull(other, server);
      expect((await missingImages(other, SPACE)).sort()).toEqual([image, cell].sort());

      expect(await fetchImages(other, server)).toEqual({ fetched: 2, missing: 0 });

      expect(await missingImages(other, SPACE)).toEqual([]);
      expect(await (await localFile(other, SPACE, image))!.blob.text()).toBe("image");
      expect(await localFile(other, SPACE, attachment)).toBeUndefined();
      expect(await fetchImages(other, server)).toEqual({ fetched: 0, missing: 0 });
    } finally {
      other.close();
    }
  });

  it("counts images not uploaded yet as missing, for later, and stops when offline", async () => {
    await pull(store, server);
    await store.write(SPACE, "b1", "block", {
      page: "p",
      position: "V",
      kind: "image",
      props: { url: fileUrl("AbCdEfGhIjKlMnOpQrStUv") },
    });

    expect(await fetchImages(store, server)).toEqual({ fetched: 0, missing: 1 });

    server.offline = true;
    await expect(fetchImages(store, server)).rejects.toThrow();
  });
});
