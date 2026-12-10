> [!NOTE]
> This project contains AI-generated code.

# Sodeli

Pages, notes and databases, on your own server. A web app and a desktop app for macOS, Windows and Linux, served by a small PHP server with MySQL.

- `app/`: the client, React 19, TypeScript, Vite and Mantine, built into a single `index.html`, which also runs in Electron
- `server/`: PHP with Slim 4 and MySQL, which serves that `index.html` and the API at `/api`

## Development

You need Node 24 (`nvm use`), PHP 8.3 or later with `pdo_mysql`, Composer, and Docker for MySQL.

```sh
docker compose up -d                    # MySQL 8.4 on localhost:3306

cd server
composer install
cp config.example.php config.php        # matches compose.yaml's MySQL
composer migrate
composer serve                          # http://localhost:8080; the first account needs the code in var/install-code-…

cd app                                  # in a second terminal
npm install
npm run dev                             # http://localhost:5173, with /api proxied to the server
npm run dev:desktop                     # the same in Electron
```

### Checks

```sh
cd server && composer test && composer stan && composer cs
cd app && npm run lint && npm test && npm run build
cd app && npm run e2e                   # Playwright, web, phones and desktop, on docker compose's sodeli_test, in the
                                        # background: SODELI_E2E_FOREGROUND=1 shows the desktop app's windows
```

The end-to-end tests run a PHP server of their own on port 8181, with a `config.php` they write to `app/e2e/.tmp/`, and empty the test database before each test, writing their install code into `server/var/install-code-of-the-end-to-end-tests`. The installer's test runs a second one on port 8182, without a `config.php`. `SODELI_E2E_DB_HOST`, `_PORT`, `_NAME`, `_USER` and `_PASSWORD` point them at another MySQL. The first run needs Chromium and WebKit: `npx playwright install chromium webkit`. The projects `mobile-iphone` (WebKit) and `mobile-pixel` (Chromium) go through a few flows on a phone, `mobile-ipad` (WebKit) checks that an iPad, upright and as narrow as Split View, has the desktop's layout; each sets the screen's size, which tells a phone from an iPad.

The server's database tests (the migrator's, and every test of the API that needs the database) run against MySQL when these are set, and are skipped otherwise:

```sh
export SODELI_TEST_DSN='mysql:host=127.0.0.1;port=3306;dbname=sodeli_test;charset=utf8mb4'
export SODELI_TEST_DB_USER=sodeli SODELI_TEST_DB_PASSWORD=sodeli
```

### The production build, locally

```sh
cd app && npm run build && cp -R dist/. ../server/ui/         # the server serves it at http://localhost:8080
npm start                                                     # Electron on sodeli://app/, with the server at localhost:8080
npm run package -- --dir                                      # this platform's app in app/release/
```

## Installing a server

A server is installed once, from a release, and then updates itself from GitHub's releases. There's no deployment: CI only builds and tests.

You need a webspace with PHP 8.3 or later (with `pdo_mysql`, `json`, `openssl` and `mbstring`; `curl`, `zip` and `sodium` for updates), a MySQL 8.0 or MariaDB 10.6 database of its own, HTTPS, and FTP access.

1. Create the database and its user, with `utf8mb4`.
2. Upload Sodeli, one of two ways:
   - **The zip:** download `sodeli-server-<version>.zip` from the [latest release](https://github.com/xLion-ch/Sodeli/releases/latest), unpack it, and upload its contents into the installation's folder.
   - **`sodeli-install.php` alone:** upload it from the same release into the folder the domain points at, and open `https://<server>/sodeli-install.php`. It checks the webspace, downloads the latest package from GitHub, checks it's signed with Sodeli's key, unpacks it, and deletes itself. It needs PHP to reach GitHub and to write that folder; everything it unpacks belongs to PHP's user, so updates can always write their files.
3. Point the domain's document root at the installation's `public/`. If the host doesn't allow that, point it at the installation's folder itself: its `.htaccess` sends everything into `public/`.
4. Open the address right away. The installer asks, step by step, for the install code, which the server writes into a file of `var/` whose name starts with `install-code-` and goes on at random, for you to read by FTP (so nobody else can install it first, even where `var/` is served by mistake); checks what the webspace offers; then asks for the database, the emails (optional), the cron and the update setting; and writes `config.php`. Where PHP may not write it, it hands `config.php` over as a download, to upload by FTP. Then it makes the first account, the admin, who invites everyone else, or restores a server's backup instead.

PHP must be able to write to `var/`, where Sodeli keeps its files (`var/files/`, outside `public/`): back it up with the database. `files` in `config.php` limits a file's size (50 MB by default), an account's total (2 GB) and the server's (10 GB): fit them to the hosting's disk quota. The host may limit a request's size too (Apache's `LimitRequestBody`), and PHP its time (`max_execution_time`), which large files over a slow connection can reach. Every setting is in `config.php`, which the installer writes with `config.example.php`'s comments: change them there by FTP.

An installation's folder holds `config.php`, `var/`, `public/` (the loader, `index.php`, which runs the version `var/current` names) and `versions/<version>/` (the code of each version kept). A server set up by hand, without the installer, takes `config.example.php` as `config.php`; opening it then asks only for the install code and the admin.

### The cron

The webspace runs nothing by itself. Have a cron service (the host's own cron, cron-job.org, or any scheduler) call `https://<server>/api/cron` every five minutes, with `config.php`'s `cron_token` as the header `Authorization: Bearer <token>`; the installer shows both. The token never goes into the address, where it would end up in logs and in the cron service's lists: a call with `?token=<token>`, which servers took before, is refused, and the admin's settings under Server say so. Choose a cron service that can send a header. Each call sends the tasks' reminders that are due, updates the server as the admin chose, and makes the nightly backup (Backups and moving a server below). `/api/reminders/run` and `reminders_token`, their names from before, still work.

### Updates

The admin's settings (Server) show the version, a newer release, the update log, and the requirements, and choose how updates come:

- **Install by themselves** (the installer's default): the cron checks every six hours or so and installs a new release of the same major version. A new major version waits for a click.
- **Tell me**: the cron checks; the admins get one email per new version, and see it in the app.
- **Off**: the settings check when opened.

An update downloads the release's package, installs it only if its manifest carries the signature of Sodeli's release key and the package matches it, unpacks it into `versions/<version>/` a step at a time (a webspace cuts long requests short), checks every file, migrates the database, then switches `var/current` over. Until it switches, the running version serves everything: migrations only add, so it works on the newer schema. The previous version stays, to go back to in the settings; and when a new version doesn't start at all, the loader goes back to it by itself. Where PHP may not write `versions/` or reach GitHub, upload `versions/<version>/` from the release's zip by FTP instead, and switch to it in the settings.

The desktop app updates itself within hours of a release, so it may be newer than a server whose admin updates later. The server's API only adds, so older apps keep working with newer servers; `/api/health` tells its API level, and an app too new for its server says so. The desktop app connects to a server by HTTPS; by plain http only to one on the same computer or local network (localhost, a private address, a `.local` name), and asks again for one it took that way before.

### Moving a server from before the installer

Once, by FTP: back up the server (settings › Backup) and its `var/`; upload a release zip's `public/` and `versions/` into the server's folder, keeping `config.php` and `var/`; delete the old `src/`, `vendor/`, `migrations/`, `bin/`, `ui/` and `VERSION`. Open the app, choose the update setting under Server, and point the cron at `/api/cron`.

### Accounts and logins

The admin invites everyone else, by a link that makes one account within a week. A link the admin emailed makes it with that address alone; another, where the server sends emails, with an address confirmed by a code emailed there, so that no one takes someone else's. An account logs in by its password, with an OTP or a passkey as a second step where it turns that on, or by a passkey alone. The desktop app logs in with a passkey through the browser, on a page of the server's domain that hands the app a one-time code: the page says that it logs in the app on that computer and never to send it on, and keeps the code out of any link that could be copied.

Each device logged in has its own token, which works until it's logged out there, logged out from Settings › Devices, or hasn't reached the server for 90 days; a device that comes back after that asks for the login again, and then sends what it changed offline. Calendar passwords don't expire this way.

Logging out asks first, and deletes the account's data from the device: its pages and files, its encryption key, and what the device remembers of it, such as its tabs and views; where changes haven't reached the server, it offers to sync them first. A device logged out by the server keeps its data until the next login, to send what it changed: the same account's login does, another account's deletes it. The desktop app deletes it as it connects to another server, after asking.

Settings › Password changes the password, with the current one, and logs out the account's other devices; its calendar passwords stay.

A forgotten password is reset two ways, each of which logs out every device of the account; a second step stays as it was. Where the server sends emails, Forgot your password? on the login screen emails the account a code, valid for an hour and five tries, to type there with the new password. The email holds no link, since it would name the server by the request's address, which whoever asks chooses. Asking answers alike whether the address has an account or not, and in as much time: the email goes after the answer where PHP can end it first (PHP-FPM, LiteSpeed), else the answer takes three seconds either way. Everywhere, the admin makes a reset link for an account in the settings (Accounts), valid for a day and once, and hands it over; it lets whoever has it into the account, so it asks for the admin's password or a passkey first. The admin can't read encrypted pages either way: a reset gives the account, not its key.

The admin removes an account there too, after their password or a passkey: it can't log in any more, and its devices are logged out. Its spaces that no one else is a member of are deleted, with their pages and files; in spaces it shares, the others keep everything, and where it was the last owner, the member there longest becomes owner. Its links stop working.

Wrong passwords count, for 15 minutes, by the address they come from (20; an IPv6 address by its /64, which one connection usually has whole), by the account from that address (10), and by the account from all addresses together (200); past any of them, logins wait. So a stranger who knows someone's email address only holds up their own address, not its owner. Each attempt counts before it's checked, so that many sent at once can't all get through. Calendar passwords count by address alone (20), since they're random and too many to guess. Wrong codes for a second step count by account, 10 in 15 minutes and 30 a day, past which that account's codes wait; where the server sends emails, a wrong one after the right password tells the account by email that someone may have it, at most once an hour.

Owners and editors share a page by link: whoever has it sees the page and its subpages without an account, and edits them where the link is editable. A link shows them as they are now, never what they said before, nor what blocks moved in from other pages held. It lasts until it's revoked, or until its maker leaves the space or is taken out of it. A link may also end on a day, and ask for a password first, both optional, set as it's made and changed later in the page's Links (servers from API level 3 on). An ended link leads nowhere, but stays listed, to extend. The password is kept hashed; typing it opens the link in that browser for 30 days, or until the link ends, and a new password, or none, asks everyone again. Wrong passwords count by address and by link, as logins do.

### On a phone

The web app installs like an app, and then opens without the server too. On an iPhone, open the server in Safari, then Share › Add to Home Screen, with Open as Web App on. On Android, Chrome offers Install app in its menu. It keeps its own data, apart from the browser's, so it asks for the login once. Its icons are `app/public/app-icons/`, drawn from `app/resources/icon-square.svg` by `npm run icons`.

On a phone it has a bar at the foot, Home, Search, Tasks and New page, in place of the tabs, and Search offers the pages last opened; an iPad's is the desktop's layout. On Android, a long press on its icon offers New page and Tasks, and other apps share links and text into it: the page picker asks where the new page goes. iOS has neither.

### Reminders of tasks

A task (a check list item) with a due date reminds of itself: at its time, or at 9:00 on its day. Browsers get the reminder as Web Push, once they turn it on in the settings (Reminders); the desktop app shows it by itself while a window is open. The server sends Web Push when the cron calls it (see The cron above), and answers how many reminders it sent.

The server makes its VAPID key on first use, in `var/push-key.pem`: keep it with `var/`, since browsers subscribed with it. PHP needs its curl and openssl extensions. A reminder more than a day late, say after the cron stopped for a while, is dropped rather than sent. On an iPhone, reminders reach the web app added to the Home Screen, not Safari's tabs.

### Emails

With `mail` set in `config.php` (the installer asks for it, with a test email), the server sends emails through PHPMailer: an invitation's link, to the address the admin gives (the link shows in the settings either way), a code that confirms the address of an account an invitation without one makes, a note to someone a space was shared with, a code for a forgotten password, a warning when the right password was followed by a wrong code, new releases to the admins, and tasks' reminders to those who turn on Remind me by email too in the settings (Reminders), off by default. Set `mail.from` to the sender, and `mail.smtp` to the host's SMTP server ("tls" is STARTTLS, usually on port 587; "ssl" usually on 465), or leave its host empty for PHP's `mail()`. An empty `from` sends none. An email that can't be sent goes into PHP's error log, never failing the request. Emails are written in the recipient's language where their settings name one (the device that last turned email reminders on or off), else in the sender's browser's. Reminders by email need the cron above too.

### Calendars

A database's calendars show its rows with a date as events in any CalDAV client: calendar apps on computers and phones, or any other that speaks CalDAV. Each calendar is set up in its database (the calendar button by the views): its date property, a filter, its events' title (property tokens and text), values for events made in the client, and a colour. The client logs in with the account's email address and a calendar password made in the settings (Calendar passwords), which works for CalDAV alone and can be revoked. Clients that find calendars by themselves need only the server's address (`/.well-known/caldav` leads to `/caldav/`); others take a calendar's own address, which its settings show.

Events go both ways: a title, a date, notes (the row's other properties as "Property: value" lines, then its page as plain text) and events added, moved between calendars or deleted there change the database's rows. Recurring events are refused, and alerts ignored. The web server must pass PROPFIND, REPORT, PROPPATCH, MOVE and the Authorization header on to PHP (`public/.htaccess` does the latter); some shared hosts' firewalls refuse such methods, which is untested beyond PHP's built-in server.

To see what a client sends, set `caldav.record` in `config.php`: every CalDAV request and its answer goes into `var/caldav/`, the password left out. Such files replay as tests in `server/tests/fixtures/caldav-client/`, whose requests are written by hand after common clients' and not recorded from any.

### Encryption

Every user can turn on encryption in the settings (Encryption), off by default. Their devices then encrypt their pages with a key only they have, so that the server stores them without being able to read them. The key is made on the device, shown once to copy, write down or download, and pasted back before anything is encrypted. Every other device of the account asks for it after logging in, typed, pasted, or scanned as a QR code that a device with the key shows (Settings › Encryption › Show key, after the password or a passkey).

- **Encrypted:** the spaces only the user is a member of: their pages' titles and icons, blocks, database cells, properties, views, versions, files and their names, and tasks' reminder texts.
- **Not encrypted:** spaces with other members, pages shared by link (with their subpages), and databases shown as calendars (with their rows), which those they're shared with must read. Sharing something encrypted asks first, then stores it unencrypted; once it's no longer shared, the app offers to encrypt it again. A page made encrypted under one that isn't, by a device that didn't know yet, is stored unencrypted after its next sync. Every page shows which it is with a lock beside its buttons.
- **A lost key is lost data.** No one can recover it, not the admin either. Without a device that still has it, Reset encryption deletes what's encrypted on the server and starts over with a new key from what the device still has.
- **The server still knows the shape:** how many pages, spaces and blocks there are, how they nest and are ordered, their sizes, when they changed and from which device, which blocks are tasks and when they're due, how large the files are. Not what any of it says.
- **The server can't change what it can't read, but it can hold back.** Every value is sealed to its space, record and field, so the server can neither alter it nor move it elsewhere. Yet which value is current it learns from stamps it can see: it could serve an older value of a field again as new, withhold changes or leave out records, and devices wouldn't notice.
- **The web app trusts its server,** which sends it: a server that has been tampered with could send an app that reads the key. Encryption guards against whoever reads the server's database, files or backups, not against whoever runs the server. The desktop app carries its own build, from its release, and loads none from the server: it's the one to use where that matters.
- **Devices hold plaintext, and the key,** as they always did: the key protects the server's copy, not a device's. The desktop app keeps the key encrypted by the system (Keychain, DPAPI, or a Linux secret service); the browser as it is, beside the device's login token, so a script that got into the page could read both. The CSP lets the page run its own script alone. A token works until its device is logged out, the password changes, or it goes unused for 90 days (Accounts and logins above).
- **Backups the hosting makes of MySQL** from before encryption was turned on still hold the old text until they expire. The account's own backup (Backup above) is made on the device and holds plaintext.

Reminders of encrypted tasks come by Web Push with their text sealed, which the browser opens; by email they say only that a task is due, with a link. Turning encryption on or off rewrites everything on the server, a page of records at a time, resumable when interrupted, with its progress in the settings.

### Backups and moving a server

Every user can back up their spaces in the settings (Backup): a ZIP of their pages, every version and the files, which restores on any Sodeli server as new spaces. The admin can also back up the whole server there: every table and file, made by the app a page at a time, since the webspace runs nothing long. It asks for the admin's password or a passkey first, so that an admin's device left logged in isn't enough, and again once 15 minutes went by without it. To move a server, or bring one back, install the same version on the new one as above, and at the installer's last step choose to restore the backup instead of creating an admin. The backup holds the server's secrets (password hashes, OTP secrets, devices' token hashes): keep it safe. A backup is a plain ZIP without ZIP64, so it stays below 4 GB.

Each hour the cron backs the server up by itself, into `var/backup/`: its first call in an hour, in PHP's time zone, starts it once the last one is complete, and the calls after it go on, a page of rows each, since a call has 25 seconds; the last complete backup is `var/backup/current/`, replaced by the next one once that's complete. It's the admin's backup as a folder, without the files, which stay in `var/files/` rather than taking their room twice. To fetch it, set `backup.webdav` in `config.php`, a user name and a password of at least 16 characters, and point a sync tool that speaks WebDAV, such as a NAS's (Synology's Cloud Sync, set to download only), at `https://<server>/backup/` with them. It shows the backup read-only, as the ZIP holds it: `sodeli-backup.json` and `tables/` from the last hourly backup, and `files/` as they are now, so a file comes over once. A ZIP of the folder the sync tool fills restores as the admin's backup does, the folder itself or its contents. Without `backup.webdav`, `/backup/` answers 404; wrong passwords count by address, as calendar passwords do, 20 in 15 minutes. It holds what the admin's backup holds, every account's pages and the server's secrets: keep its password, and the copy, as safe. Its tables are written over a few minutes, not at one instant, as the admin's are, and files changed since, such as by an account turning on encryption, come as they are now. Like CalDAV, it needs the web server to pass PROPFIND on to PHP.

## Releases

CI tests every push and pull request, and builds and tests the server package each time. A push to `main` also builds the installers on macOS, Windows and Linux, then waits for the `release` environment's reviewer: approve it (Review deployments, in the run) to release that commit; leave it, or cancel the run, and nothing is released (GitHub drops a pending approval after 30 days, and the run then shows as failed). Actions › CI › Run workflow on `main` does the same for a commit whose run was cancelled. Once approved, it signs the server package's manifest (`sodeli-server.json`) with the Ed25519 key in the secret `SODELI_RELEASE_KEY`, and publishes the installers, the server package, its manifest and signature, and `sodeli-install.php` as the GitHub release `v<version>`. The version is `app/package.json`'s major and minor version, with the number of commits as the patch version (`node app/scripts/version.js`). Servers and desktop apps update themselves from the latest release.

In the repository's settings: an environment `release`, limited to `main`, with you as its required reviewer, holding the secret `SODELI_RELEASE_KEY`, an Ed25519 private key in PEM. Servers check its signature with the public key in `server/src/Update/ReleaseKey.php` (and `server/install/sodeli-install.php`). Keep a copy of the private key offline: GitHub never shows a secret again, and without the key, servers update only by hand. To change it, make a new pair (`openssl genpkey -algorithm ed25519`), add its public key (`openssl pkey -pubout -outform DER | tail -c 32 | base64`) to both files and release; once servers have that release, swap the secret and remove the old key.

To build a server package locally: `cd server && composer install --no-dev && php bin/package.php <version> ../app/dist ../release`, after `npm run build` in `app/`; `php ../.github/scripts/test-package.php ../release/sodeli-server-<version>.zip` tests it as CI does.

The builds aren't signed. On macOS, the first launch needs System Settings › Privacy & Security › Open Anyway. On Windows, it needs SmartScreen's More info › Run anyway.

## License

Sodeli is licensed under the [Apache License 2.0](LICENSE), as PDFLion is. What it's made of allows that: its libraries are under permissive licences, except two with a weak copyleft, which binds only their own code. BlockNote's files stay under the MPL-2.0, and PHPMailer stays under the LGPL-2.1, unchanged in the server's `vendor/`.

## Credits

The app is built on:

- [React](https://react.dev) by Meta (MIT)
- [Mantine](https://mantine.dev) by Vitaly Rtishchev (MIT)
- [Tabler Icons](https://tabler.io/icons) by Paweł Kuna, the app's icons and pages' icons (MIT)
- [BlockNote](https://github.com/TypeCellOS/BlockNote) by TypeCell, the editor (MPL-2.0)
- [TanStack Router](https://tanstack.com/router) by Tanner Linsley, which routes the app's paths (MIT)
- [Day.js](https://day.js.org) by iamkun, for the date pickers (MIT)
- [pdfmake](https://github.com/bpampuch/pdfmake) by Bartek Pampuch, which makes the PDF export (MIT)
- [Temml](https://temml.org) by Ron Kok, which draws formulas (MIT)
- [Shiki](https://shiki.style) by Pine Wu and Anthony Fu, which colours code blocks (MIT)
- [uqr](https://github.com/unjs/uqr) by Anthony Fu, the QR codes that set up two-factor login and show the encryption key (MIT)
- [jsQR](https://github.com/cozmo/jsQR) by Cosmo Wolfe, which reads the encryption key's QR code from the camera (Apache-2.0)
- [Electron](https://www.electronjs.org) (MIT)
- [electron-updater](https://github.com/electron-userland/electron-builder/tree/master/packages/electron-updater), which downloads and installs the desktop app's updates (MIT)

The server is built on:

- [Slim](https://www.slimframework.com) (MIT)
- [Slim-Psr7](https://github.com/slimphp/Slim-Psr7) (MIT)
- [PHP-DI](https://php-di.org) by Matthieu Napoli (MIT)
- [PHPMailer](https://github.com/PHPMailer/PHPMailer), which sends emails (LGPL-2.1-only)
- [WebAuthn](https://github.com/lbuchs/WebAuthn) by Lukas Buchs, for passkeys (MIT)

The app's libraries include:

- [Tiptap](https://tiptap.dev) (MIT)
- [ProseMirror](https://prosemirror.net) by Marijn Haverbeke (MIT)
- [prosemirror-highlight](https://github.com/ocavue/prosemirror-highlight) by ocavue (MIT)
- [@handlewithcare/prosemirror-inputrules](https://www.npmjs.com/package/@handlewithcare/prosemirror-inputrules) (MIT)
- [lib0](https://github.com/dmonad/lib0) by Kevin Jahns (MIT)
- [Frimousse](https://frimousse.liveblocks.io) by Liveblocks, BlockNote's emoji picker, which the editor turns off (MIT)
- [Emojibase](https://github.com/milesj/emojibase) by Miles Johnson, whose emoji names and search words are in BlockNote's emoji data (MIT)
- [emoji-data](https://github.com/iamcal/emoji-data) by Cal Henderson, its emoji shortcodes (MIT)
- [Unicode CLDR](https://cldr.unicode.org) by Unicode, its emoji names in German, French and Italian (Unicode-3.0)
- [Floating UI](https://floating-ui.com) (MIT)
- [tabbable](https://github.com/focus-trap/tabbable) by David Clark (MIT)
- [react-remove-scroll, react-style-singleton, use-callback-ref, use-sidecar and get-nonce](https://github.com/theKashey/react-remove-scroll) by Anton Korzunov (MIT)
- [react-number-format](https://github.com/s-yadav/react-number-format) by Sudhanshu Yadav (MIT)
- [clsx](https://github.com/lukeed/clsx) by Luke Edwards (MIT)
- [klona](https://github.com/lukeed/klona) by Luke Edwards (MIT)
- [tslib](https://github.com/microsoft/tslib) by Microsoft (0BSD)
- [fast-deep-equal](https://github.com/epoberezkin/fast-deep-equal) by Evgeny Poberezkin (MIT)
- [vscode-textmate](https://github.com/shikijs/vscode-textmate) by Microsoft, Shiki's (MIT)
- [TextMate grammars](https://github.com/shikijs/textmate-grammars-themes), as tm-grammars collects them for Shiki, each under its own licence
- [GitHub's themes for VS Code](https://github.com/primer/github-vscode-theme) by GitHub, the code blocks' colours (MIT)
- [oniguruma-to-es, oniguruma-parser, regex, regex-recursion and regex-utilities](https://github.com/slevithan/oniguruma-to-es) by Steven Levithan, which run the grammars (MIT)
- [hast-util-to-html, hast-util-whitespace, html-void-elements, property-information, stringify-entities, character-entities-html4, ccount, comma-separated-tokens, space-separated-tokens and zwitch](https://github.com/syntax-tree/hast-util-to-html) by Titus Wormer, Shiki's (MIT)
- [QR Code generator](https://github.com/nayuki/QR-Code-generator) by Project Nayuki, which uqr's code is modified from (MIT)

pdfmake includes:

- [PDFKit](https://github.com/foliojs/pdfkit) by Devon Govett (MIT)
- [fontkit](https://github.com/foliojs/fontkit) by Devon Govett (MIT)
- [linebreak, png.js, restructure, unicode-properties, unicode-trie, dfa, tiny-inflate and brotli.js](https://github.com/foliojs) by Devon Govett (MIT)
- [Roboto](https://github.com/googlefonts/roboto-classic) by Google, the PDF's font (Apache-2.0)
- [xmldoc](https://github.com/nfarina/xmldoc) by Nick Farina, which reads SVG pictures (MIT)
- [sax](https://github.com/isaacs/sax-js) by Isaac Z. Schlueter (BlueOak-1.0.0)
- [fflate](https://github.com/101arrowz/fflate) by Arjun Barrett (MIT)
- [noble-hashes and noble-ciphers](https://paulmillr.com/noble/) by Paul Miller (MIT)
- [core-js](https://github.com/zloirock/core-js) by Denis Pushkarev (MIT)
- [SWC's helpers](https://github.com/swc-project/swc) (Apache-2.0)
- [buffer](https://github.com/feross/buffer) by Feross Aboukhadijeh (MIT)
- [ieee754](https://github.com/feross/ieee754) by Feross Aboukhadijeh (BSD-3-Clause)
- [base64-js](https://github.com/beatgammit/base64-js) by T. Jameson Little (MIT)
- [events](https://github.com/browserify/events) by Browserify (MIT)
- [process](https://github.com/defunctzombie/node-process) by Roman Shtylman (MIT)
- [clone](https://github.com/pvorb/node-clone) by Paul Vorbach (MIT)
- [FileSaver.js](https://github.com/eligrey/FileSaver.js) by Eli Grey (MIT)
- [fromcodepoint](https://mths.be/fromcodepoint) by Mathias Bynens (MIT)
- [webpack's runtime](https://webpack.js.org) (MIT)

electron-updater includes:

- [builder-util-runtime](https://github.com/electron-userland/electron-builder/tree/master/packages/builder-util-runtime) (MIT)
- [debug](https://github.com/debug-js/debug) by TJ Holowaychuk and Josh Junon (MIT)
- [ms](https://github.com/vercel/ms) by Vercel (MIT)
- [sax](https://github.com/isaacs/sax-js) by Isaac Z. Schlueter, which reads the release feed (BlueOak-1.0.0)
- [fs-extra](https://github.com/jprichardson/node-fs-extra) by JP Richardson (MIT)
- [jsonfile](https://github.com/jprichardson/node-jsonfile) by JP Richardson (MIT)
- [graceful-fs](https://github.com/isaacs/node-graceful-fs) by Isaac Z. Schlueter and Ben Noordhuis (BlueOak-1.0.0)
- [universalify](https://github.com/RyanZim/universalify) by Ryan Zimmerman (MIT)
- [js-yaml](https://github.com/nodeca/js-yaml) by Vitaly Puzrin, which reads the update files (MIT)
- [argparse](https://github.com/nodeca/argparse) (Python-2.0)
- [lazy-val](https://github.com/develar/lazy-val) by Vladimir Krivosheev (MIT)
- [lodash.escaperegexp and lodash.isequal](https://lodash.com) by the JS Foundation (MIT)
- [semver](https://github.com/npm/node-semver) by Isaac Z. Schlueter, which compares versions (ISC)
- [tiny-typed-emitter](https://github.com/binier/tiny-typed-emitter) by Zurab Benashvili (MIT)

Electron includes:

- [Chromium](https://www.chromium.org) (BSD-3-Clause), and the third-party code listed in its `LICENSES.chromium.html`
- [Node.js](https://nodejs.org) (MIT)
- [Squirrel.Mac](https://github.com/Squirrel/Squirrel.Mac) by GitHub, which installs updates on macOS (MIT)
- [Mantle](https://github.com/Mantle/Mantle) (MIT)
- [ReactiveObjC](https://github.com/ReactiveCocoa/ReactiveObjC) (MIT)

The server's libraries include:

- [FastRoute](https://github.com/nikic/FastRoute) by Nikita Popov (BSD-3-Clause)
- [PSR interfaces and http-message-util](https://www.php-fig.org) by PHP-FIG (MIT)
- [Invoker](https://github.com/PHP-DI/Invoker) by PHP-DI (MIT)
- [serializable-closure](https://github.com/laravel/serializable-closure) by Laravel (MIT)
- [getallheaders](https://github.com/ralouphie/getallheaders) by Ralph Khattar (MIT)
- [polyfill-ctype](https://github.com/symfony/polyfill-ctype) by Symfony (MIT)

Sodeli is built and tested with:

- [Vite](https://vite.dev) by Evan You (MIT)
- [@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react) (MIT)
- [vite-plugin-singlefile](https://github.com/richardtallent/vite-plugin-singlefile) by Richard Tallent (MIT)
- [TypeScript](https://www.typescriptlang.org) by Microsoft (Apache-2.0)
- [ESLint](https://eslint.org) (MIT)
- [typescript-eslint](https://typescript-eslint.io) (MIT)
- [eslint-plugin-react-hooks](https://github.com/facebook/react/tree/main/packages/eslint-plugin-react-hooks) by Meta (MIT)
- [eslint-plugin-react-refresh](https://github.com/ArnaudBarre/eslint-plugin-react-refresh) by Arnaud Barré (MIT)
- [globals](https://github.com/sindresorhus/globals) by Sindre Sorhus (MIT)
- [Prettier](https://prettier.io) (MIT)
- [Vitest](https://vitest.dev) (MIT)
- [fake-indexeddb](https://github.com/dumbmatter/fakeIndexedDB) by Jeremy Scheff (Apache-2.0)
- [Playwright](https://playwright.dev) by Microsoft (Apache-2.0)
- [PostCSS](https://postcss.org) by Andrey Sitnik (MIT)
- [postcss-preset-mantine](https://github.com/mantinedev/postcss-preset-mantine) (MIT)
- [postcss-simple-vars](https://github.com/postcss/postcss-simple-vars) by Andrey Sitnik (MIT)
- [concurrently](https://github.com/open-cli-tools/concurrently) by Kimmo Brunfeldt (MIT)
- [wait-on](https://github.com/jeffbski/wait-on) by Jeff Barczewski (MIT)
- [electron-builder](https://www.electron.build) (MIT)
- [NSIS](https://nsis.sourceforge.io), which electron-builder uses for the Windows installer (Zlib)
- [fpm](https://github.com/jordansissel/fpm) by Jordan Sissel, which electron-builder uses for the Linux package (MIT)
- [Composer](https://getcomposer.org) (MIT)
- [PHPUnit](https://phpunit.de) by Sebastian Bergmann (BSD-3-Clause)
- [PHPStan](https://phpstan.org) (MIT)
- [PHP CS Fixer](https://cs.symfony.com) (MIT)
- [MySQL](https://www.mysql.com) by Oracle, the database of development and the tests (GPL-2.0-only)
- [setup-php](https://github.com/shivammathur/setup-php) by Shivam Mathur, which sets up PHP there (MIT)
- [actions/checkout, setup-node, cache, upload-artifact and download-artifact](https://github.com/actions) by GitHub, which run the tests and builds on GitHub Actions (MIT)
- [GitHub CLI](https://cli.github.com) by GitHub, with which CI publishes the releases (MIT)
- [OpenSSL](https://www.openssl.org) by the OpenSSL Project, with which CI signs the server package's manifest (Apache-2.0)
- [Xvfb](https://gitlab.freedesktop.org/xorg/xserver) by X.Org, the virtual display the end-to-end tests run on in CI (MIT)

The licence texts ship with each part: the server's libraries' in `vendor/`, Electron's in the desktop app's `LICENSE.electron.txt`, and Chromium's in `LICENSES.chromium.html`. About Sodeli (the ⓘ at the sidebar's foot) lists the same projects under Licences.
