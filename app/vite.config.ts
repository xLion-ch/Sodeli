/// <reference types="vitest/config" />
import { randomUUID } from "node:crypto";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";

// The build is one self-contained dist/index.html, with its script and styles inlined: the server serves it at every
// path outside /api (server/src/Http/Action/UiAction.php), and the desktop app at sodeli://app/ (electron/protocol.ts).
// No lazy chunks, no asset files, nothing from a CDN. Beside it, public/ adds only sw.js, the web app's service
// worker, which the server serves at /sw.js. The inlined code goes after index.html's splash, which a slow connection
// thus shows from the first kilobytes, and the page carries its build's id.
//
// In development, /api goes to composer serve in server/, so the page has one origin, as in production.
export default defineConfig({
  plugins: [react(), viteSingleFile(), codeAfterSplash(), buildId(), onlyOurEmojiLanguages()],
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

/**
 * A random id for each build, in <meta name="sodeli-build">: the service worker (public/sw.js) reads it from the page
 * it keeps, and the page from itself, so that the page learns of a newer build (src/pageUpdate.ts).
 */
function buildId(): Plugin {
  const id = randomUUID();
  return {
    name: "sodeli-build-id",
    transformIndexHtml: () => [{ tag: "meta", attrs: { name: "sodeli-build", content: id }, injectTo: "head" }],
  };
}

/**
 * The inlined styles and script, megabytes, from the head to the end of the body, after index.html's splash: the
 * browser paints the splash while the rest of the page still arrives. After vite-plugin-singlefile has inlined them
 * (it escapes "</script" inside the script), so it comes after it in the plugins.
 */
function codeAfterSplash(): Plugin {
  const blocks: [string, string][] = [
    ['<style rel="stylesheet" crossorigin>', "</style>"],
    ['<script type="module" crossorigin>', "</script>"],
  ];
  return {
    name: "sodeli-code-after-splash",
    apply: "build",
    enforce: "post",
    generateBundle: {
      order: "post",
      handler(_options, bundle) {
        const page = bundle["index.html"];
        if (page?.type !== "asset") return;
        let html = String(page.source);
        const moved: string[] = [];
        for (const [open, close] of blocks) {
          const start = html.indexOf(open);
          const end = start < 0 ? -1 : html.indexOf(close, start);
          if (end < 0) this.error(`index.html has no ${open}…${close} to move`);
          moved.push(html.slice(start, end + close.length));
          html = html.slice(0, start) + html.slice(end + close.length);
        }
        const bodyEnd = html.lastIndexOf("</body>");
        if (bodyEnd < 0) this.error("index.html has no </body>");
        page.source = html.slice(0, bodyEnd) + moved.join("\n") + "\n" + html.slice(bodyEnd);
      },
    },
  };
}
