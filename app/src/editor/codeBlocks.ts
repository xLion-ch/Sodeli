import { createCodeBlockSpec } from "@blocknote/core";
import { SyntaxHighlightingExtension } from "@blocknote/core/extensions";
import bash from "@shikijs/langs/bash";
import c from "@shikijs/langs/c";
import cpp from "@shikijs/langs/cpp";
import csharp from "@shikijs/langs/csharp";
import css from "@shikijs/langs/css";
import diff from "@shikijs/langs/diff";
import dockerfile from "@shikijs/langs/dockerfile";
import go from "@shikijs/langs/go";
import graphql from "@shikijs/langs/graphql";
import html from "@shikijs/langs/html";
import ini from "@shikijs/langs/ini";
import java from "@shikijs/langs/java";
import javascript from "@shikijs/langs/javascript";
import json from "@shikijs/langs/json";
import kotlin from "@shikijs/langs/kotlin";
import latex from "@shikijs/langs/latex";
import lua from "@shikijs/langs/lua";
import markdown from "@shikijs/langs/markdown";
import php from "@shikijs/langs/php";
import powershell from "@shikijs/langs/powershell";
import python from "@shikijs/langs/python";
import ruby from "@shikijs/langs/ruby";
import rust from "@shikijs/langs/rust";
import scss from "@shikijs/langs/scss";
import sql from "@shikijs/langs/sql";
import swift from "@shikijs/langs/swift";
import toml from "@shikijs/langs/toml";
import tsx from "@shikijs/langs/tsx";
import typescript from "@shikijs/langs/typescript";
import xml from "@shikijs/langs/xml";
import yaml from "@shikijs/langs/yaml";
import githubDark from "@shikijs/themes/github-dark-default";
import { createHighlighterCore } from "shiki/core";
import { createJavaScriptRegexEngine } from "shiki/engine/javascript";
import { t } from "../i18n";

/**
 * Code blocks' languages: a code block names one, from its menu at its top right or by "```php " typed as it starts,
 * and its code is coloured as that language's (Shiki, with GitHub's dark theme, as code blocks are dark). Each key is
 * the one a block stores, and Shiki's name for it; aliases are what "```" also takes. The grammars are in the build,
 * as it loads nothing else, and run on Shiki's JavaScript engine: the CSP has no WebAssembly.
 */
export const CODE_LANGUAGES: Record<string, { name: string; aliases?: string[] }> = {
  text: {
    // Read as the menu shows it.
    get name() {
      return t("editor.plainText");
    },
    aliases: ["txt", "plaintext", "plain", "none"],
  },
  bash: { name: "Bash", aliases: ["sh", "shell", "shellscript", "zsh"] },
  c: { name: "C", aliases: ["h"] },
  cpp: { name: "C++", aliases: ["c++", "hpp", "cc"] },
  csharp: { name: "C#", aliases: ["cs", "c#"] },
  css: { name: "CSS" },
  diff: { name: "Diff", aliases: ["patch"] },
  dockerfile: { name: "Dockerfile", aliases: ["docker"] },
  go: { name: "Go", aliases: ["golang"] },
  graphql: { name: "GraphQL", aliases: ["gql"] },
  html: { name: "HTML", aliases: ["htm"] },
  ini: { name: "INI", aliases: ["properties", "conf"] },
  java: { name: "Java" },
  // Shiki's JavaScript is JSX's too.
  javascript: { name: "JavaScript", aliases: ["js", "mjs", "cjs", "jsx"] },
  json: { name: "JSON", aliases: ["jsonc"] },
  kotlin: { name: "Kotlin", aliases: ["kt", "kts"] },
  latex: { name: "LaTeX", aliases: ["tex"] },
  lua: { name: "Lua" },
  markdown: { name: "Markdown", aliases: ["md"] },
  php: { name: "PHP" },
  powershell: { name: "PowerShell", aliases: ["ps1", "ps", "pwsh"] },
  python: { name: "Python", aliases: ["py"] },
  ruby: { name: "Ruby", aliases: ["rb"] },
  rust: { name: "Rust", aliases: ["rs"] },
  scss: { name: "SCSS", aliases: ["sass"] },
  sql: { name: "SQL", aliases: ["mysql", "postgresql", "sqlite"] },
  swift: { name: "Swift" },
  toml: { name: "TOML" },
  tsx: { name: "TSX" },
  typescript: { name: "TypeScript", aliases: ["ts", "mts", "cts"] },
  xml: { name: "XML", aliases: ["svg", "xsl"] },
  yaml: { name: "YAML", aliases: ["yml"] },
};

const GRAMMARS = [
  bash,
  c,
  cpp,
  csharp,
  css,
  diff,
  dockerfile,
  go,
  graphql,
  html,
  ini,
  java,
  javascript,
  json,
  kotlin,
  latex,
  lua,
  markdown,
  php,
  powershell,
  python,
  ruby,
  rust,
  scss,
  sql,
  swift,
  toml,
  tsx,
  typescript,
  xml,
  yaml,
];

/**
 * BlockNote's code block, with the languages. A block whose language isn't one of them (from an older page, or an
 * import) shows as plain text, and keeps the language it names: BlockNote's menu refuses to show one it doesn't list.
 */
export function createCodeBlock() {
  const spec = createCodeBlockSpec({ defaultLanguage: "text", supportedLanguages: CODE_LANGUAGES });
  const render = spec.implementation.render!;
  spec.implementation.render = function (block, editor) {
    const shown =
      block.props.language in CODE_LANGUAGES ? block : { ...block, props: { ...block.props, language: "text" } };
    return render.call(this as never, shown, editor);
  };
  return spec;
}

/** The editor's highlighting of code blocks, by the block's language. */
export const codeHighlighting = SyntaxHighlightingExtension({
  createHighlighter: () =>
    createHighlighterCore({
      themes: [githubDark],
      langs: GRAMMARS,
      engine: createJavaScriptRegexEngine({ forgiving: true }),
    }),
});
