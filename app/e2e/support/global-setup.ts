import fs from "node:fs";
import path from "node:path";
import { APP_DIR, SERVER_DIR } from "./env";

/**
 * The server serves the app's build, which `npm run e2e` makes first, from ui/: index.html, sw.js, the web app's
 * manifest and its icons, as a version's folder holds them.
 */
export default function globalSetup(): void {
  const dist = path.join(APP_DIR, "dist");
  if (!fs.existsSync(path.join(dist, "index.html")))
    throw new Error("No build: run npm run build first, or npm run e2e");
  const ui = path.join(SERVER_DIR, "ui");
  fs.mkdirSync(ui, { recursive: true });
  for (const file of ["index.html", "sw.js", "manifest.webmanifest"]) {
    fs.copyFileSync(path.join(dist, file), path.join(ui, file));
  }
  fs.cpSync(path.join(dist, "app-icons"), path.join(ui, "app-icons"), { recursive: true });
}
