import type { TextId } from "./i18n/texts";

/**
 * The third-party projects Sodeli is made of and made with, for About Sodeli's Licences (InfoDialog), which
 * credits.test.ts checks against the project's credits. A new dependency goes in with what it bundles: the app's are what Vite puts into dist/index.html, the server's what `composer licenses
 * --no-dev` lists, the desktop app's what `npm ls --omit=dev --all` lists.
 */

export interface Component {
  name: string;
  /** Who makes it. */
  by?: string;
  /** An SPDX identifier where there is one. */
  license?: string;
  /** The project's home page or repository. */
  url: string;
}

export interface CreditsGroup {
  heading: TextId;
  /** The {name} in the heading, such as "pdfmake" in "pdfmake includes". */
  of?: string;
  components: Component[];
}

/** Sodeli's own licence, in LICENSE. */
export const LICENSE = { name: "Apache License 2.0", url: "https://www.apache.org/licenses/LICENSE-2.0" };

export const CREDITS: CreditsGroup[] = [
  {
    heading: "credits.app",
    components: [
      { name: "React", by: "Meta", license: "MIT", url: "https://react.dev" },
      { name: "Mantine", by: "Vitaly Rtishchev", license: "MIT", url: "https://mantine.dev" },
      { name: "Tabler Icons", by: "Paweł Kuna", license: "MIT", url: "https://tabler.io/icons" },
      { name: "BlockNote", by: "TypeCell", license: "MPL-2.0", url: "https://github.com/TypeCellOS/BlockNote" },
      { name: "TanStack Router", by: "Tanner Linsley", license: "MIT", url: "https://tanstack.com/router" },
      { name: "Day.js", by: "iamkun", license: "MIT", url: "https://day.js.org" },
      { name: "pdfmake", by: "Bartek Pampuch", license: "MIT", url: "https://github.com/bpampuch/pdfmake" },
      // Formulas (editor/math.ts), and their styles in editor/temml.css.
      { name: "Temml", by: "Ron Kok", license: "MIT", url: "https://temml.org" },
      // Code blocks' colours (editor/codeBlocks.ts).
      { name: "Shiki", by: "Pine Wu and Anthony Fu", license: "MIT", url: "https://shiki.style" },
      // The QR code of two-factor login's setup (components/QrCode.tsx).
      { name: "uqr", by: "Anthony Fu", license: "MIT", url: "https://github.com/unjs/uqr" },
      // Reads the encryption key's QR code from the camera (components/encryption/QrScanner.tsx).
      { name: "jsQR", by: "Cosmo Wolfe", license: "Apache-2.0", url: "https://github.com/cozmo/jsQR" },
      { name: "Electron", license: "MIT", url: "https://www.electronjs.org" },
      // Downloads and installs the desktop app's updates (electron/updates.ts).
      {
        name: "electron-updater",
        license: "MIT",
        url: "https://github.com/electron-userland/electron-builder/tree/master/packages/electron-updater",
      },
    ],
  },
  {
    heading: "credits.server",
    components: [
      { name: "Slim", license: "MIT", url: "https://www.slimframework.com" },
      { name: "Slim-Psr7", license: "MIT", url: "https://github.com/slimphp/Slim-Psr7" },
      { name: "PHP-DI", by: "Matthieu Napoli", license: "MIT", url: "https://php-di.org" },
      { name: "PHPMailer", license: "LGPL-2.1-only", url: "https://github.com/PHPMailer/PHPMailer" },
      { name: "WebAuthn", by: "Lukas Buchs", license: "MIT", url: "https://github.com/lbuchs/WebAuthn" },
    ],
  },
  {
    // What else Vite bundles into dist/index.html, from React, Mantine, BlockNote and uqr, but pdfmake.
    heading: "credits.appIncludes",
    components: [
      { name: "Tiptap", license: "MIT", url: "https://tiptap.dev" },
      { name: "ProseMirror", by: "Marijn Haverbeke", license: "MIT", url: "https://prosemirror.net" },
      {
        name: "prosemirror-highlight",
        by: "ocavue",
        license: "MIT",
        url: "https://github.com/ocavue/prosemirror-highlight",
      },
      {
        name: "@handlewithcare/prosemirror-inputrules",
        license: "MIT",
        url: "https://www.npmjs.com/package/@handlewithcare/prosemirror-inputrules",
      },
      { name: "lib0", by: "Kevin Jahns", license: "MIT", url: "https://github.com/dmonad/lib0" },
      // BlockNote's emoji picker, which the editor turns off, and its emoji data (its NOTICE.txt): names, search
      // words, shortcodes. vite.config.ts keeps only the app's languages.
      { name: "Frimousse", by: "Liveblocks", license: "MIT", url: "https://frimousse.liveblocks.io" },
      { name: "Emojibase", by: "Miles Johnson", license: "MIT", url: "https://github.com/milesj/emojibase" },
      { name: "emoji-data", by: "Cal Henderson", license: "MIT", url: "https://github.com/iamcal/emoji-data" },
      { name: "Unicode CLDR", by: "Unicode", license: "Unicode-3.0", url: "https://cldr.unicode.org" },
      { name: "Floating UI", license: "MIT", url: "https://floating-ui.com" },
      { name: "tabbable", by: "David Clark", license: "MIT", url: "https://github.com/focus-trap/tabbable" },
      {
        name: "react-remove-scroll, react-style-singleton, use-callback-ref, use-sidecar and get-nonce",
        by: "Anton Korzunov",
        license: "MIT",
        url: "https://github.com/theKashey/react-remove-scroll",
      },
      {
        name: "react-number-format",
        by: "Sudhanshu Yadav",
        license: "MIT",
        url: "https://github.com/s-yadav/react-number-format",
      },
      { name: "clsx", by: "Luke Edwards", license: "MIT", url: "https://github.com/lukeed/clsx" },
      { name: "klona", by: "Luke Edwards", license: "MIT", url: "https://github.com/lukeed/klona" },
      { name: "tslib", by: "Microsoft", license: "0BSD", url: "https://github.com/microsoft/tslib" },
      {
        name: "fast-deep-equal",
        by: "Evgeny Poberezkin",
        license: "MIT",
        url: "https://github.com/epoberezkin/fast-deep-equal",
      },
      // Shiki's, with the grammars and the theme editor/codeBlocks.ts takes.
      {
        name: "vscode-textmate",
        by: "Microsoft",
        license: "MIT",
        url: "https://github.com/shikijs/vscode-textmate",
      },
      {
        name: "TextMate grammars, as tm-grammars collects them, each under its own licence",
        url: "https://github.com/shikijs/textmate-grammars-themes",
      },
      {
        name: "GitHub's themes for VS Code",
        by: "GitHub",
        license: "MIT",
        url: "https://github.com/primer/github-vscode-theme",
      },
      {
        name: "oniguruma-to-es, oniguruma-parser, regex, regex-recursion and regex-utilities",
        by: "Steven Levithan",
        license: "MIT",
        url: "https://github.com/slevithan/oniguruma-to-es",
      },
      {
        name: "hast-util-to-html, hast-util-whitespace, html-void-elements, property-information, stringify-entities, character-entities-html4, ccount, comma-separated-tokens, space-separated-tokens and zwitch",
        by: "Titus Wormer",
        license: "MIT",
        url: "https://github.com/syntax-tree/hast-util-to-html",
      },
      // uqr's QR codes are made by its code, modified.
      {
        name: "QR Code generator",
        by: "Project Nayuki",
        license: "MIT",
        url: "https://github.com/nayuki/QR-Code-generator",
      },
    ],
  },
  {
    // Bundled in pdfmake/build/pdfmake.js and vfs_fonts.js, as the paths in pdfmake.js.map name them.
    heading: "credits.includes",
    of: "pdfmake",
    components: [
      { name: "PDFKit", by: "Devon Govett", license: "MIT", url: "https://github.com/foliojs/pdfkit" },
      { name: "fontkit", by: "Devon Govett", license: "MIT", url: "https://github.com/foliojs/fontkit" },
      {
        name: "linebreak, png.js, restructure, unicode-properties, unicode-trie, dfa, tiny-inflate and brotli.js",
        by: "Devon Govett",
        license: "MIT",
        url: "https://github.com/foliojs",
      },
      { name: "Roboto", by: "Google", license: "Apache-2.0", url: "https://github.com/googlefonts/roboto-classic" },
      { name: "xmldoc", by: "Nick Farina", license: "MIT", url: "https://github.com/nfarina/xmldoc" },
      { name: "sax", by: "Isaac Z. Schlueter", license: "BlueOak-1.0.0", url: "https://github.com/isaacs/sax-js" },
      { name: "fflate", by: "Arjun Barrett", license: "MIT", url: "https://github.com/101arrowz/fflate" },
      {
        name: "noble-hashes and noble-ciphers",
        by: "Paul Miller",
        license: "MIT",
        url: "https://paulmillr.com/noble/",
      },
      { name: "core-js", by: "Denis Pushkarev", license: "MIT", url: "https://github.com/zloirock/core-js" },
      { name: "SWC's helpers", license: "Apache-2.0", url: "https://github.com/swc-project/swc" },
      { name: "buffer", by: "Feross Aboukhadijeh", license: "MIT", url: "https://github.com/feross/buffer" },
      { name: "ieee754", by: "Feross Aboukhadijeh", license: "BSD-3-Clause", url: "https://github.com/feross/ieee754" },
      { name: "base64-js", by: "T. Jameson Little", license: "MIT", url: "https://github.com/beatgammit/base64-js" },
      { name: "events", by: "Browserify", license: "MIT", url: "https://github.com/browserify/events" },
      { name: "process", by: "Roman Shtylman", license: "MIT", url: "https://github.com/defunctzombie/node-process" },
      { name: "clone", by: "Paul Vorbach", license: "MIT", url: "https://github.com/pvorb/node-clone" },
      { name: "FileSaver.js", by: "Eli Grey", license: "MIT", url: "https://github.com/eligrey/FileSaver.js" },
      { name: "fromcodepoint", by: "Mathias Bynens", license: "MIT", url: "https://mths.be/fromcodepoint" },
      { name: "webpack's runtime", license: "MIT", url: "https://webpack.js.org" },
    ],
  },
  {
    // In app.asar, as npm ls --omit=dev --all lists it.
    heading: "credits.includes",
    of: "electron-updater",
    components: [
      {
        name: "builder-util-runtime",
        license: "MIT",
        url: "https://github.com/electron-userland/electron-builder/tree/master/packages/builder-util-runtime",
      },
      { name: "debug", by: "TJ Holowaychuk and Josh Junon", license: "MIT", url: "https://github.com/debug-js/debug" },
      { name: "ms", by: "Vercel", license: "MIT", url: "https://github.com/vercel/ms" },
      { name: "sax", by: "Isaac Z. Schlueter", license: "BlueOak-1.0.0", url: "https://github.com/isaacs/sax-js" },
      { name: "fs-extra", by: "JP Richardson", license: "MIT", url: "https://github.com/jprichardson/node-fs-extra" },
      { name: "jsonfile", by: "JP Richardson", license: "MIT", url: "https://github.com/jprichardson/node-jsonfile" },
      {
        name: "graceful-fs",
        by: "Isaac Z. Schlueter and Ben Noordhuis",
        license: "BlueOak-1.0.0",
        url: "https://github.com/isaacs/node-graceful-fs",
      },
      { name: "universalify", by: "Ryan Zimmerman", license: "MIT", url: "https://github.com/RyanZim/universalify" },
      { name: "js-yaml", by: "Vitaly Puzrin", license: "MIT", url: "https://github.com/nodeca/js-yaml" },
      { name: "argparse", license: "Python-2.0", url: "https://github.com/nodeca/argparse" },
      { name: "lazy-val", by: "Vladimir Krivosheev", license: "MIT", url: "https://github.com/develar/lazy-val" },
      {
        name: "lodash.escaperegexp and lodash.isequal",
        by: "the JS Foundation",
        license: "MIT",
        url: "https://lodash.com",
      },
      { name: "semver", by: "Isaac Z. Schlueter", license: "ISC", url: "https://github.com/npm/node-semver" },
      {
        name: "tiny-typed-emitter",
        by: "Zurab Benashvili",
        license: "MIT",
        url: "https://github.com/binier/tiny-typed-emitter",
      },
    ],
  },
  {
    heading: "credits.includes",
    of: "Electron",
    components: [
      { name: "Chromium", license: "BSD-3-Clause", url: "https://www.chromium.org" },
      { name: "Node.js", license: "MIT", url: "https://nodejs.org" },
      { name: "Squirrel.Mac", by: "GitHub", license: "MIT", url: "https://github.com/Squirrel/Squirrel.Mac" },
      { name: "Mantle", license: "MIT", url: "https://github.com/Mantle/Mantle" },
      { name: "ReactiveObjC", license: "MIT", url: "https://github.com/ReactiveCocoa/ReactiveObjC" },
    ],
  },
  {
    // In server/vendor/, as composer licenses --no-dev lists it.
    heading: "credits.serverIncludes",
    components: [
      { name: "FastRoute", by: "Nikita Popov", license: "BSD-3-Clause", url: "https://github.com/nikic/FastRoute" },
      { name: "PSR interfaces and http-message-util", by: "PHP-FIG", license: "MIT", url: "https://www.php-fig.org" },
      { name: "Invoker", by: "PHP-DI", license: "MIT", url: "https://github.com/PHP-DI/Invoker" },
      {
        name: "serializable-closure",
        by: "Laravel",
        license: "MIT",
        url: "https://github.com/laravel/serializable-closure",
      },
      { name: "getallheaders", by: "Ralph Khattar", license: "MIT", url: "https://github.com/ralouphie/getallheaders" },
      { name: "polyfill-ctype", by: "Symfony", license: "MIT", url: "https://github.com/symfony/polyfill-ctype" },
    ],
  },
  {
    heading: "credits.tools",
    components: [
      { name: "Vite", by: "Evan You", license: "MIT", url: "https://vite.dev" },
      { name: "@vitejs/plugin-react", license: "MIT", url: "https://github.com/vitejs/vite-plugin-react" },
      {
        name: "vite-plugin-singlefile",
        by: "Richard Tallent",
        license: "MIT",
        url: "https://github.com/richardtallent/vite-plugin-singlefile",
      },
      { name: "TypeScript", by: "Microsoft", license: "Apache-2.0", url: "https://www.typescriptlang.org" },
      { name: "ESLint", license: "MIT", url: "https://eslint.org" },
      { name: "typescript-eslint", license: "MIT", url: "https://typescript-eslint.io" },
      {
        name: "eslint-plugin-react-hooks",
        by: "Meta",
        license: "MIT",
        url: "https://github.com/facebook/react/tree/main/packages/eslint-plugin-react-hooks",
      },
      {
        name: "eslint-plugin-react-refresh",
        by: "Arnaud Barré",
        license: "MIT",
        url: "https://github.com/ArnaudBarre/eslint-plugin-react-refresh",
      },
      { name: "globals", by: "Sindre Sorhus", license: "MIT", url: "https://github.com/sindresorhus/globals" },
      { name: "Prettier", license: "MIT", url: "https://prettier.io" },
      { name: "Vitest", license: "MIT", url: "https://vitest.dev" },
      {
        name: "fake-indexeddb",
        by: "Jeremy Scheff",
        license: "Apache-2.0",
        url: "https://github.com/dumbmatter/fakeIndexedDB",
      },
      { name: "Playwright", by: "Microsoft", license: "Apache-2.0", url: "https://playwright.dev" },
      { name: "PostCSS", by: "Andrey Sitnik", license: "MIT", url: "https://postcss.org" },
      { name: "postcss-preset-mantine", license: "MIT", url: "https://github.com/mantinedev/postcss-preset-mantine" },
      {
        name: "postcss-simple-vars",
        by: "Andrey Sitnik",
        license: "MIT",
        url: "https://github.com/postcss/postcss-simple-vars",
      },
      {
        name: "concurrently",
        by: "Kimmo Brunfeldt",
        license: "MIT",
        url: "https://github.com/open-cli-tools/concurrently",
      },
      { name: "wait-on", by: "Jeff Barczewski", license: "MIT", url: "https://github.com/jeffbski/wait-on" },
      { name: "electron-builder", license: "MIT", url: "https://www.electron.build" },
      // electron-builder's Windows installer and Linux package.
      { name: "NSIS", license: "Zlib", url: "https://nsis.sourceforge.io" },
      { name: "fpm", by: "Jordan Sissel", license: "MIT", url: "https://github.com/jordansissel/fpm" },
      { name: "Composer", license: "MIT", url: "https://getcomposer.org" },
      { name: "PHPUnit", by: "Sebastian Bergmann", license: "BSD-3-Clause", url: "https://phpunit.de" },
      { name: "PHPStan", license: "MIT", url: "https://phpstan.org" },
      { name: "PHP CS Fixer", license: "MIT", url: "https://cs.symfony.com" },
      // compose.yaml's database, and the CI's.
      { name: "MySQL", by: "Oracle", license: "GPL-2.0-only", url: "https://www.mysql.com" },
      { name: "setup-php", by: "Shivam Mathur", license: "MIT", url: "https://github.com/shivammathur/setup-php" },
      {
        name: "actions/checkout, setup-node, cache, upload-artifact and download-artifact",
        by: "GitHub",
        license: "MIT",
        url: "https://github.com/actions",
      },
      { name: "GitHub CLI", by: "GitHub", license: "MIT", url: "https://cli.github.com" },
      // The release job's signature of the server package's manifest.
      { name: "OpenSSL", by: "the OpenSSL Project", license: "Apache-2.0", url: "https://www.openssl.org" },
      { name: "Xvfb", by: "X.Org", license: "MIT", url: "https://gitlab.freedesktop.org/xorg/xserver" },
    ],
  },
];
