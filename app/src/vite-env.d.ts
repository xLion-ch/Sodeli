/// <reference types="vite/client" />

/** What electron/preload.cts exposes. Undefined on the web. */
interface Window {
  sodeli?: {
    /** Node's process.platform: "darwin", "win32" or "linux". */
    platform: string;
  };
}
