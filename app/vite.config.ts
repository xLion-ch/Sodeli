/// <reference types="vitest/config" />
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";

// The build is one self-contained dist/index.html, with its script and styles inlined: the server serves it at every
// path outside /api (server/src/Http/Action/UiAction.php), and the desktop app at sodeli://app/ (electron/protocol.ts).
// No lazy chunks, no asset files, nothing from a CDN. Beside it, public/ adds only sw.js, the web app's service
// worker, which the server serves at /sw.js.
//
// In development, /api goes to composer serve in server/, so the page has one origin, as in production.
export default defineConfig({
  plugins: [react(), viteSingleFile(), onlyOurEmojiLanguages()],
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      "/api": { target: process.env.SODELI_API ?? "http://localhost:8080", changeOrigin: false },
    },
  },
  build: {
    target: "es2023",
    assetsInlineLimit: Number.MAX_SAFE_INTEGER,
    chunkSizeWarningLimit: 4000,
  },
  test: {
    include: ["src/**/*.test.{ts,tsx}", "electron/**/*.test.ts"],
    exclude: ["e2e/**", "node_modules/**"],
    environment: "node",
  },
});

/**
 * BlockNote's emoji data (names and search words, for its ":" picker, which the editor turns off, but which it bundles
 * anyway) in the app's languages only: the others, megabytes of them, become empty modules, which are never loaded.
 */
function onlyOurEmojiLanguages(): Plugin {
  const keep = new Set(["en", "de", "fr", "it"]);
  const omitted = "\0sodeli-emoji-language-omitted";
  return {
    name: "sodeli-emoji-languages",
    enforce: "pre",
    resolveId(source, importer) {
      if (!importer?.replace(/\\/g, "/").endsWith("@blocknote/core/dist/emoji-data.js")) return null;
      const language = /^\.\/([a-z]+)-/.exec(source)?.[1];
      return language && !keep.has(language) ? omitted : null;
    },
    load(id) {
      return id === omitted ? 'export default "";' : null;
    },
  };
}
