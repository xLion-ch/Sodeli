# Sodeli

Pages, notes and databases on the user's own server. Two parts:

- `app/`: the client, React 19, TypeScript, Vite, Mantine 9, Tabler Icons and BlockNote. Vite builds it into **one self-contained `index.html`**, served by the server in the browser and shipped inside an Electron desktop app for macOS, Windows and Linux.
- `server/`: PHP 8.3+, Slim 4 and MySQL. `public/index.php` serves that `index.html` at every path and the API at `/api`.

[README.md](README.md) covers setting up, installing and updating a server, releasing, the licence and the credits. The desktop app, its CI and its releases follow [PDFLion](https://github.com/xLion-ch/PDFLion)'s conventions.

## Ground rules

- **Never commit** unless the user asks for it. Leave changes in the working tree and suggest a commit message.
- **Never name Claude as a co-author**: no `Co-Authored-By` trailer, no "Generated with Claude Code", in commits and pull requests alike.
- When something needs a decision, stop and ask, and add the outcome to Decisions below.
- Check library APIs against the installed sources (`app/node_modules/…`, `server/vendor/…`), never from memory. Before relying on an Electron API, check its `@platform` in `electron.d.ts`.
- Follow each desktop platform's conventions (on macOS the app outlives its last window; on Windows and Linux it quits). Code is written on a Mac: report anything Windows- or Linux-specific as unverified.
- The server runs on a shared webspace: PHP, MySQL, Apache with `.htaccess`, FTP. No SSH, Node, long-running processes, WebSockets or cron.
- Every third-party project goes into `CREDITS` in `app/src/credits.ts` and README's Credits, with its link and licence, including what it bundles and what only builds or tests Sodeli. `credits.test.ts` keeps the two in step. Sodeli is Apache-2.0: nothing GPL or AGPL ships without a decision.

## Layout

```
app/src/          the React app: screens/, components/, editor/ (BlockNote), database/ (views), store/ (IndexedDB,
                  sync), export/ and import/ (Markdown, PDF), backup/, shortcuts/, reminders/, i18n/texts.ts (every text)
app/electron/     the desktop app's main process, one module per concern; preload.cts exposes window.sodeli
app/e2e/          Playwright: web/ in Chromium, desktop/ in Electron, against a PHP server on port 8181
server/src/       namespace Sodeli\: Kernel.php (routes), Http/Action/ (one class per route), Account/, Sync/, Push/,
                  Mail/, Backup/, Database/, CalDav/ (calendars for CalDAV clients), Install/ (the installer),
                  Update/ (releases, the updater, the package builder)
server/migrations/  NNNN_name.php, each returning a list of SQL statements
server/public/index.php  the loader: runs versions/<var/current>/bootstrap.php, or server/ itself in development
server/cron.php   the cron from the command line, for hosts that block their own calls: a fake /api/cron through the loader
server/install/   sodeli-install.php, the one-file installer a release carries
server/ui/, var/  the app's build in development, and runtime files (gitignored); config.php holds the secrets (gitignored)
```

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

## How it fits together

- **Installed once, updated from releases.** A release's `sodeli-server-<version>.zip` (`Update\Package`) holds the loader, `public/index.php`, and `versions/<version>/` with the code, `vendor/` and the app's build. Without `config.php`, `Kernel::createInstaller()` serves the installer (`/setup` in the app, `/api/setup/*`), unlocked by `var/install-code`. `Update\Updater` installs a release a bounded step at a time, from the admin's settings or the cron (`/api/cron`): download, check against the manifest signed with `Update\ReleaseKey`, unpack, check `files.sha256`, migrate with the running version's `Migrator`, then switch `var/current`. So migrations only ever add, and the API too (`Api::LEVEL` in `/api/health`): servers run older versions than the desktop app.
- **One build, two hosts.** No lazy chunks, asset files, CDNs or web fonts. Beside `index.html` only `sw.js`, the manifest and the app icons. The desktop app serves the build at `sodeli://app/` and forwards `/api` to the configured server (`protocol.ts`), so the page always has one origin.
- **The API** is always `/api` on the page's origin, called only from `src/api/client.ts` with the device's bearer token. Errors are JSON; a `ClientError` carries a code the app translates.
- **The CSP** allows the build's inline script by its SHA-256. `ContentSecurityPolicy.php` and `electron/csp.ts` must stay in step. No `unsafe-eval`.
- **Local first**: the app reads and writes only IndexedDB and syncs in the background by polling.
- **The web app opens from its service worker** (`public/sw.js`): the kept page at once, then the server's, by its ETag (`UiAction`, gzipped from `var/ui-cache/`); a newer build is offered as a reload (`pageUpdate.ts`), told apart by `<meta name="sodeli-build">`. The page's code comes after a splash in `index.html` (`vite.config.ts`), so a first visit on a slow connection isn't white.
- **CalDAV** at `/caldav/`, outside the API: Basic Auth with a calendar password (a `devices` row of kind `caldav`, which the API refuses). The server reads a database as the app does (`CalDav\Database`, `Filters`, `Title`, tested on fixtures shared with the app's tests in `server/tests/fixtures/`) and writes rows as a device would (`Sync\ServerWrites`: later stamps, the app's position keys, through `Pushes`).
- **Files** live on the device first, are uploaded after the changes, served by the server only as sandboxed attachments, and go into a trash once nothing uses them.

## Conventions

- Server: one invokable action per route, answering through `Json::respond()`. SQL only through PDO with bound parameters, no ORM, `utf8mb4_unicode_ci`. Never edit a migration that may have run: add one, and add columns rather than renaming; the running version must work on the schema of the next. A migration stays a file returning SQL statements (`Manifest::MIGRATION_FORMAT`). Validate every input and check every permission on the server.
- App: Prettier with `--print-width 120`. Every text in `i18n/texts.ts` in English, German, French and Italian (Swiss German: "ss", never "ß"). Mantine and Tabler first, colours from the theme. Inside BlockNote blocks Mantine doesn't work: use plain elements with the theme's CSS variables. Everything Vite bundles is a devDependency; `dependencies` is only electron-updater, pinned.
- Desktop security: `contextIsolation`, `sandbox`, no `nodeIntegration`; `window.sodeli` through `contextBridge` only; main validates every IPC message; no navigation off the origin; only `http`, `https` and `mailto` open externally; fuses as in `electron-builder.yml`.

## CI and releases

`.github/workflows/ci.yml` runs `server`, `app`, `e2e`, `server-package` and `server-package-test` (`.github/scripts/test-package.php`: installs the package, and updates the latest release's to it) for pull requests and pushes. A push to `main` (or "Run workflow" on it) also builds the installers, then waits for the `release` environment's reviewer: only an approved run signs `sodeli-server.json` with `SODELI_RELEASE_KEY` and publishes the GitHub release `v<version>`. The version is `package.json`'s major and minor with the commit count as the patch (`scripts/version.js`). Installers aren't signed. Actions are pinned to commits.

## Decisions

- One `index.html` for web and desktop; the desktop app forwards `/api` rather than calling it cross-origin. TypeScript, not JSDoc.
- Config in `config.php`, a PHP array. Migrations as plain PHP files run by `Migrator`.
- Accounts by invitation; the first admin needs the install code, which the server writes to `var/install-code`. Login by password with optional OTP or passkeys (lbuchs/webauthn); the desktop app logs in with a passkey through the system browser.
- Bearer tokens per device, the server keeping only their SHA-256.
- Sync is Sodeli's own operation log: records with fields, a hybrid logical clock, latest stamp wins per field, fractional positions for order. Spaces are the unit of sync and sharing (owner, editor, reader).
- Editor: BlockNote's MPL packages only, never `@blocknote/xl-*`. One record per block.
- Pages and spaces have icons: a Tabler icon in a theme colour (`icon:<name>:<colour>`); emoji given before stay. No covers.
- Databases: pages of kind `database`, rows as pages, a field per cell; properties and views as records.
- Read-only and editable links, backups made and restored by the app, Markdown both ways, the PDF by pdfmake on the device.
- Reminders by hand-written Web Push and by email through PHPMailer; an outside cron calls `/api/reminders/run`.
- Rows as tasks: a date property may make its rows with a date tasks, done by a checkbox property it names (none: never done), and reminding at their start (a day at 9:00). The device keeps the row's `remindAt`, also after pulling others' changes.
- Keyboard shortcuts: "Mod" is Cmd on Apple systems, Ctrl elsewhere; the desktop menu owns the keys it lists.
- Calendars: virtual calendars by CalDAV, written by hand at `/caldav/`, for any CalDAV client. A database's rows are events, edited and created there as rows, through calendar passwords that are valid for CalDAV alone.
- Servers, no deployment: installed once from the release's server zip, or by `sodeli-install.php` alone, which downloads and unpacks it; then a step-by-step installer in the app, unlocked by a code the server writes to `var/install-code` for the admin to read by FTP, writes `config.php`, where every setting stays. A server updates itself from GitHub's releases, by the admin's click or on the cron call: each version in `versions/<v>/`, picked by `var/current`, migrated before switching, installed only if the release's manifest carries an Ed25519 signature by the key only the approved release job has (public keys in the server's code), and the zip matches the SHA-256 in it. "Automatic" installs releases within the same major version. Every push to `main` waits for approval to become a release; only an approved one does. The desktop app has no built-in server.
- The web app opens from the service worker's copy, never waiting for the network; a newer build waits for the user's reload, or the next start. It may thus run a build older than its server's for a while, which the API's only adding allows.
- Cron: an outside call to `/api/cron`, or, where the host's firewall refuses its own calls, `php cron.php https://<server>` from the host's scheduler. The release ships `cron.php` beside `config.php`, and the updater replaces it as it does the loader.
- Licence: Apache-2.0, as PDFLion's. BlockNote (MPL-2.0) and PHPMailer (LGPL-2.1) are the only copyleft dependencies, and theirs binds only their own code.
