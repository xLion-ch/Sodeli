import { useEffect, useState } from "react";
import { EditorFiles } from "../editor/files";
import { useFileServer } from "../store/viewing";
import { useStore } from "../store/useStore";

/**
 * A space's files as the editor has them (editor/files.ts): shown from blob: URLs, made from the file on this device,
 * or fetched and then kept, and saved. Its URLs live as long as the component does.
 */
export function useSpaceFiles(space: string): EditorFiles {
  const store = useStore();
  const fileServer = useFileServer();
  const [files] = useState(() => new EditorFiles(store, space, fileServer));
  useEffect(() => {
    files.open();
    return () => files.close();
  }, [files]);
  return files;
}

/**
 * A blob: URL for a file of the space, such as an image in a database's cell. Undefined while it
 * loads, "" when it isn't here and can't be fetched.
 */
export function useFileUrl(space: string, url: string | null): string | undefined {
  const files = useSpaceFiles(space);
  const [resolved, setResolved] = useState<{ url: string; shown: string }>();

  useEffect(() => {
    if (url === null) return;
    let current = true;
    void files.resolve(url).then((shown) => {
      if (current) setResolved({ url, shown });
    });
    return () => {
      current = false;
    };
  }, [files, url]);

  return url !== null && resolved?.url === url ? resolved.shown : undefined;
}
