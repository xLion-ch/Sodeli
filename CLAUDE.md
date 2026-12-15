# Sodeli

Pages, notes and databases on the user's own server.

- `app/`: React 19, TypeScript, Vite, Mantine 9, Tabler Icons, BlockNote. Built into **one self-contained `index.html`**, served by the server and shipped in an Electron desktop app (macOS, Windows, Linux).
- `server/`: PHP 8.3+, Slim 4, MySQL. Serves that `index.html` at every path and the API at `/api`.

The desktop app, its CI and releases follow [PDFLion](https://github.com/xLion-ch/PDFLion)'s conventions.

## Ground rules

- **Never commit** unless asked. Leave changes in the working tree and suggest a commit message.
- **Never name Claude as a co-author**, in commits or pull requests.
- When something needs a decision, stop and ask, then add the outcome to Decisions below.
- **Keep this file short**: only what the code doesn't say, one line per point.
- **Never reference a Markdown file**, here or in anything else you write: no README, no docs, no other `.md`.
- Check library APIs against the installed sources (`app/node_modules`, `server/vendor`), never from memory; for Electron, check `@platform` in `electron.d.ts`.
- Follow each desktop platform's conventions. Code is written on a Mac: report anything Windows- or Linux-specific as unverified.
- The server runs on a shared webspace: PHP, MySQL, Apache, FTP. No SSH, Node, long-running processes, WebSockets or cron.
- Every third-party project goes into `app/src/credits.ts`, with link and licence. Nothing GPL or AGPL without a decision.

## Commands

```sh
docker compose up -d                       # MySQL, with sodeli and sodeli_test
cd server && composer install && cp config.example.php config.php
composer serve | migrate | test | stan | cs
cd app && npm install
npm run dev | dev:desktop                  # the app at :5173, /api proxied to composer serve
npm run lint && npm test && npm run build  # what CI runs
npm run e2e                                # build, then Playwright
```

Run the checks of every side you changed before calling work done.

## Constraints

- **Servers run older versions than apps**: they update themselves from signed releases, a step at a time. So migrations and the API only ever add.
- **One build, two hosts**: no lazy chunks, asset files, CDNs or web fonts. The desktop app serves the build at `sodeli://app/` and forwards `/api`, so the page always has one origin.
- **The CSP** allows the build's inline script by its hash: `ContentSecurityPolicy.php` and `electron/csp.ts` stay in step. No `unsafe-eval`.
- **Local first**: the app reads and writes only IndexedDB, and syncs in the background. The API is called only from `src/api/client.ts`.

## Conventions

- Server: one invokable action per route, answering through `Json::respond()`. SQL only through PDO with bound parameters. Never edit a migration that may have run: add one, add columns rather than rename. Validate every input and check every permission.
- App: Prettier with `--print-width 120`. Every text in `i18n/texts.ts` in English, German, French and Italian (Swiss German: "ss", never "ß"). Mantine and Tabler first, colours from the theme; inside BlockNote blocks, plain elements with the theme's CSS variables. Everything Vite bundles is a devDependency.
- Desktop: `contextIsolation`, `sandbox`, no `nodeIntegration`; `window.sodeli` through `contextBridge` only; main validates every IPC message; only `http`, `https` and `mailto` open externally.

## Decisions

- Sync: Sodeli's own operation log of records, a hybrid logical clock, latest stamp wins per field, fractional positions. Spaces are the unit of sync and sharing.
- Editor: BlockNote's MPL packages only, never `@blocknote/xl-*`. One record per block. Databases are pages, rows are pages.
- Completed tasks are shown or hidden per page, the account's own choice, kept in its personal space.
- Language: the account's own choice, kept in its personal space, else each device's; choosing reloads the page, and other devices follow at their next start.
- Icons: a Tabler icon in a theme colour. No covers.
- Sidebar: every space a section of its own, with its pages and its menu, no switcher; pages made without a place go into the space of the page last opened.
- The spaces' order is the account's own, kept in its personal space; spaces it hasn't placed follow, personal first, then by name.
- Code blocks: Shiki on its JavaScript engine (no WebAssembly in the CSP), with a fixed set of grammars in the build (`editor/codeBlocks.ts`).
- Swipes in the installed web app replace the system's back and forward: from the left edge, the sidebar on the home screen or a first-level page, else back in history; from the right edge, the outline.
- The installed web app on an iPad behaves as the desktop app does: what's for phones is for phones only, a screen whose shorter side is under 600 px. The edge swipes stay below `sm`, iPads included.
- Outline: a rail of marks at a page's right edge that opens on hover or click, pinned open per device; a drawer on narrow screens. Depth counts levels from the page's shallowest heading.
- Reminders by hand-written Web Push and by email (PHPMailer), sent when an outside cron calls the server. Calendars by hand-written CalDAV, for any client.
- Hourly backup: the cron writes the admin's backup as a folder into `var/backup/`, tables only, over several calls from its first in each hour (PHP's time zone); files stay in `var/files/`. A read-only WebDAV at `/backup/`, with a login in `config.php`, shows both as the ZIP's layout, for a NAS to sync.
- Servers update themselves from GitHub releases signed by the approved release job; every push to `main` waits for approval to become a release.
- The web app opens from its service worker's copy; a newer build waits for a reload.
- Accounts, logins, resets, devices, links and the cron work as they do now; change them only by decision.
- Links end a year ahead at most; one without an end ends a year after it was made.
- Wrong passwords count by address, alone or with the account or link, never by account or link alone, which anyone could fill.
- OTP secrets are sealed with a key the server makes in `var/secret-key`; backups carry it beside the tables.
- No encryption: removed after v0.2.121, with what was encrypted; migration 0019's columns stay, unused, and so does the reset of pulls before `compacted_seq`.
- Logging out asks first and deletes the account's data from the device; a logout by the server keeps it until the next login. The desktop app deletes it on another server, after asking.
- Licence: Apache-2.0. BlockNote (MPL-2.0) and PHPMailer (LGPL-2.1) are the only copyleft dependencies.
