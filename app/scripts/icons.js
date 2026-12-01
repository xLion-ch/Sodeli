#!/usr/bin/env node
/**
 * Draws the web app's icons (public/app-icons/) from resources/icon-square.svg, with Playwright's Chromium, which the
 * end-to-end tests install anyway: the Home Screen's on iOS (apple-touch-icon.png) and the manifest's. Opaque PNGs,
 * since iOS fills transparency with black. Run it again after changing the SVG, and commit what it writes.
 *
 *   npm run icons
 */
import { chromium } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(fileURLToPath(import.meta.url), "..", "..");
const SVG = path.join(ROOT, "resources/icon-square.svg");
const OUT = path.join(ROOT, "public/app-icons");

/** File names and sizes: those manifest.webmanifest and index.html name. */
export const ICONS = [
  ["apple-touch-icon.png", 180],
  ["icon-192.png", 192],
  ["icon-512.png", 512],
];

const svg = fs.readFileSync(SVG, "utf8");
fs.mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch();
try {
  for (const [name, size] of ICONS) {
    const page = await browser.newPage({ viewport: { width: size, height: size } });
    await page.setContent(
      `<!doctype html><style>html,body{margin:0}svg{display:block;width:${size}px;height:${size}px}</style>${svg}`,
    );
    await page.screenshot({ path: path.join(OUT, name), omitBackground: false });
    await page.close();
    console.log(`public/app-icons/${name}: ${size} × ${size}`);
  }
} finally {
  await browser.close();
}
