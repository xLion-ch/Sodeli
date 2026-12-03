# Sodeli

Pages, notes and databases on the user's own server.

- `app/`: React 19, TypeScript, Vite, Mantine 9, Tabler Icons, BlockNote. Built into **one self-contained `index.html`**, served by the server and shipped in an Electron desktop app (macOS, Windows, Linux).
- `server/`: PHP 8.3+, Slim 4, MySQL. Serves that `index.html` at every path and the API at `/api`.

[README.md](README.md) covers setup, servers, releases, encryption and credits. The desktop app, its CI and releases follow [PDFLion](https://github.com/xLion-ch/PDFLion)'s conventions.

## Ground rules

- **Never commit** unless asked. Leave changes in the working tree and suggest a commit message.
- **Never name Claude as a co-author**, in commits or pull requests.
- When something needs a decision, stop and ask, then add the outcome to Decisions below.
- Check library APIs against the installed sources (`app/node_modules`, `server/vendor`), never from memory; for Electron, check `@platform` in `electron.d.ts`.
- Follow each desktop platform's conventions. Code is written on a Mac: report anything Windows- or Linux-specific as unverified.
- The server runs on a shared webspace: PHP, MySQL, Apache, FTP. No SSH, Node, long-running processes, WebSockets or cron.
- Every third-party project goes into `app/src/credits.ts` and README's Credits, with link and licence (`credits.test.ts` keeps them in step). Nothing GPL or AGPL without a decision.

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

- TypeScript, not JSDoc. Config in `config.php`; migrations as PHP files returning SQL.
- Accounts by invitation; the first admin needs the install code. Login by password, with optional OTP or passkeys. Bearer tokens per device, stored as SHA-256, which expire after 90 days unused.
- The admin's backup, reset links and removing accounts need a fresh confirmation, by password or passkey, which lasts 15 minutes past its last use on that device.
- Removing an account deletes the spaces no one else is a member of; in shared ones, where it was the last owner, the member there longest becomes owner.
- Forgotten passwords: the admin's reset link (a day, once), or where the server sends emails a code by email (an hour, five tries), never a link, which would name the server by the request's Host.
- A new password, changed or reset, logs out the account's other devices; calendar passwords stay.
- Wrong passwords count by address, by account and address, and by account with a high cap (20, 10, 200 in 15 minutes), so no stranger locks an account out; calendar passwords by address alone.
- Sync: Sodeli's own operation log of records, a hybrid logical clock, latest stamp wins per field, fractional positions. Spaces are the unit of sync and sharing.
- Editor: BlockNote's MPL packages only, never `@blocknote/xl-*`. One record per block. Databases are pages, rows are pages.
- Links show their pages as they are now, never earlier values, and last while their maker is a member of the space.
- Icons: a Tabler icon in a theme colour. No covers.
- Reminders by hand-written Web Push and by email (PHPMailer), sent when an outside cron calls the server.
- The cron sends its token as `Authorization: Bearer` alone; one in the address is refused, and the admin's server settings say so.
- Calendars by CalDAV, hand-written, for any client, through calendar passwords.
- Servers are installed once and update themselves from GitHub releases signed by the approved release job. Every push to `main` waits for approval to become a release.
- The web app opens from its service worker's copy; a newer build waits for a reload.
- Encryption: optional per account, a key made on the device that the server never sees; only spaces no one else is a member of, outside links and calendars. A lost key: turned off from a device that has it, or reset from a device's plaintext. Blocks' `kind` encrypted, a plaintext `task` alone. QR codes read by jsQR. Values sealed to their space, record and field, not to their stamp; the README says what a server that runs hostile can still do (hold back, serve older values, send a web app that reads the key), and the format stays. Turning it on keeps pages shared by link plain, with their subpages, as calendars' databases: the server lists a space's linked pages; one below API level 2 lists none.
- Views' filters and their rows' colours (tables and lists: the first rule a row meets) may count dates from today, as `relative` beside a null `value`, which older apps and the server let every row through; calendars' filters don't.
- Logging out always asks first, saying what it deletes from the device (pages, the key, the account's localStorage keys); a logout by the server deletes nothing until the next login. The desktop app deletes every account's local data as it connects to another server, after asking.
- The PDF export asks first: subpages, paper, orientation, margins, size (50–200 %, the content zoomed within the margins), page numbers, icons, a sheet per page; the choices stay on the device.
- Licence: Apache-2.0. BlockNote (MPL-2.0) and PHPMailer (LGPL-2.1) are the only copyleft dependencies.
