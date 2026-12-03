import { ApiError, OfflineError } from "../api/client";
import { saveFile } from "../export/save";
import { addFile, fileIdOf, fileProblem, fileUrl, keepFile, type LocalFile, localFile } from "../store/files";
import { FILE_BLOCKS, type FileBlock, isFileBlock } from "../store/serverConfig";
import { reportFileProblem } from "./fileProblems";
import type { LocalStore } from "../store/store";
import type { SyncServer } from "../store/sync";

/**
 * A page's files, for its editor: a file added in the editor is kept on this device (store/files.ts), and its block
 * holds `sodeli-file:<id>`; a block's file is shown from a blob: URL, made from the file here, or fetched from the
 * server first and kept here. One editor's URLs live as long as it does.
 */
export class EditorFiles {
  private readonly urls = new Map<string, Promise<string>>();
  private readonly store: LocalStore;
  private readonly space: string;
  private readonly server: Pick<SyncServer, "downloadFile">;
  private closed = false;
  private letGo: ReturnType<typeof setTimeout> | undefined;
  private editor: FileEditor | null = null;
  private blocks: readonly FileBlock[] = FILE_BLOCKS;

  constructor(store: LocalStore, space: string, server: Pick<SyncServer, "downloadFile">) {
    this.store = store;
    this.space = space;
    this.server = server;
  }

  /** The file blocks the server offers (its config.php), which upload() keeps to. */
  offer(blocks: readonly FileBlock[]): void {
    this.blocks = blocks;
  }

  /** Whether the server offers a file block, as images in the text need its image blocks. */
  offers(block: FileBlock): boolean {
    return this.blocks.includes(block);
  }

  /** The editor whose blocks it uploads files into, which upload() looks at. */
  attach(editor: FileEditor): void {
    this.editor = editor;
  }

  /**
   * BlockNote's uploadFile: keeps the file here, and answers the URL its block holds. A block the server doesn't offer,
   * which a file pasted or dropped makes by its type (a video, say), becomes a file block if that is offered. A file
   * the server wouldn't take (too large, or no room left, as far as this device knows) is refused, and the page says
   * so (fileProblems.ts). When refused, a block that a paste or drop made for it goes; one picked from the slash menu
   * stays, for another file.
   */
  readonly upload = async (file: File, blockId?: string): Promise<string | Record<string, unknown>> => {
    const block = blockId === undefined ? undefined : this.editor?.getBlock(blockId);
    const offered = block === undefined || !isFileBlock(block.type) || this.blocks.includes(block.type);
    const refuse = (reason: string) => {
      const props = block?.props as { url?: unknown; name?: unknown } | undefined;
      if (blockId !== undefined && props?.url === "" && props.name === file.name) this.editor?.removeBlocks([blockId]);
      throw new Error(reason);
    };
    if (!offered && !this.blocks.includes("file")) refuse(`The server doesn't offer ${block?.type} blocks`);
    const problem = await fileProblem(this.store, file.name, file.size);
    if (problem) {
      reportFileProblem(problem);
      refuse(problem.kind);
    }
    const url = fileUrl(await addFile(this.store, this.space, file, file.name));
    return offered ? url : { type: "file", props: { url, name: file.name } };
  };

  /**
   * BlockNote's resolveFileUrl: a blob: URL of the file a block names, or "" if it isn't here and can't be fetched
   * now. Other URLs stay as they are (the CSP shows only the app's own).
   */
  readonly resolve = (url: string): Promise<string> => {
    const id = fileIdOf(url);
    if (id === null) return Promise.resolve(url);
    let found = this.urls.get(id);
    if (!found) {
      found = this.file(id).then((file) => {
        if (!file) {
          // Not here, and not on the server (yet): asked again next time.
          this.urls.delete(id);
          return "";
        }
        if (this.closed) return "";
        return URL.createObjectURL(new Blob([file.blob], { type: shownType(file.type) }));
      });
      this.urls.set(id, found);
    }
    return found;
  };

  /** Hands the file a block names to the user, as a download or through a save dialog. False if it isn't here. */
  async save(url: string, name: string): Promise<boolean> {
    const id = fileIdOf(url);
    const file = id === null ? undefined : await this.file(id);
    if (!file) return false;
    await saveFile(name || file.name, file.blob);
    return true;
  }

  /** Keeps the editor's URLs, after close(): React's StrictMode closes and opens an effect again in development. */
  open(): void {
    this.closed = false;
    clearTimeout(this.letGo);
  }

  /** Lets go of the blob: URLs made for the editor, shortly, unless it's opened again first. */
  close(): void {
    this.closed = true;
    clearTimeout(this.letGo);
    this.letGo = setTimeout(() => {
      for (const url of this.urls.values()) void url.then((value) => value && URL.revokeObjectURL(value));
      this.urls.clear();
    }, 1_000);
  }

  /** The file, from here, or fetched from the server and kept here. Undefined if neither has it now. */
  private async file(id: string): Promise<Pick<LocalFile, "name" | "type" | "blob"> | undefined> {
    const here = await localFile(this.store, this.space, id);
    if (here) return here;
    if (this.closed) return undefined;
    try {
      const file = await this.server.downloadFile(this.space, id);
      await keepFile(this.store, this.space, id, file);
      return (await localFile(this.store, this.space, id)) ?? file;
    } catch (error) {
      if (error instanceof OfflineError || error instanceof ApiError) return undefined;
      throw error;
    }
  }
}

/** What EditorFiles needs of the editor. */
export interface FileEditor {
  getBlock(id: string): { type: string; props?: unknown } | undefined;
  removeBlocks(ids: string[]): unknown;
}

/** Each editor's files, for its toolbar's download button (fileUi.tsx), as setLinkContext does for page links. */
const editorFiles = new WeakMap<object, EditorFiles>();

export function setEditorFiles(editor: object, files: EditorFiles): void {
  editorFiles.set(editor, files);
}

export function filesOf(editor: object): EditorFiles | undefined {
  return editorFiles.get(editor);
}

/** Opening an image of the editor's in a tab of its own (ImageScreen), where the app has tabs: by its block's URL. */
const imageOpeners = new WeakMap<object, (url: string) => void>();

export function setImageOpener(editor: object, open: ((url: string) => void) | null): void {
  if (open) imageOpeners.set(editor, open);
  else imageOpeners.delete(editor);
}

export function imageOpener(editor: object): ((url: string) => void) | undefined {
  return imageOpeners.get(editor);
}

/** The path of an image's tab (ImageScreen), or null for a URL that isn't a file of the space's. */
export function imagePath(space: string, url: string): string | null {
  const id = fileIdOf(url);
  return id === null ? null : `/spaces/${encodeURIComponent(space)}/files/${encodeURIComponent(id)}`;
}

/**
 * The type a file is shown with: its own for images, video and audio, which the page shows, and octet-stream for the
 * rest, so that a page or a script uploaded never runs if its blob: URL is opened.
 */
export function shownType(type: string): string {
  return /^(image\/[\w.+-]+|video\/[\w.+-]+|audio\/[\w.+-]+)$/.test(type) ? type : "application/octet-stream";
}
