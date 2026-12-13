import type { HighlighterCore, LanguageInput } from "shiki/core";

export type MarkdownTheme = "dark" | "light";

let highlighterPromise: Promise<HighlighterCore> | undefined;

function getHighlighter() {
  highlighterPromise ??= (async () => {
    const [core, engine, githubDark, githubLight] = await Promise.all([
      import("shiki/core"),
      import("shiki/engine/javascript"),
      import("@shikijs/themes/github-dark"),
      import("@shikijs/themes/github-light"),
    ]);
    return core.createHighlighterCore({
      themes: [githubDark.default, githubLight.default],
      langs: [],
      engine: engine.createJavaScriptRegexEngine(),
    });
  })();
  return highlighterPromise;
}

/** Highlight one fenced block without Shiki's default WASM engine. */
export async function highlightCode(source: string, language: string, theme: MarkdownTheme) {
  const [highlighter, languages] = await Promise.all([getHighlighter(), import("shiki/langs")]);
  const requested = (language || "text").toLowerCase();
  const loader = (languages.bundledLanguages as Record<string, LanguageInput | undefined>)[requested];
  const lang = loader ? requested : "text";
  if (loader) await highlighter.loadLanguage(loader);
  return highlighter.codeToHtml(source, {
    lang,
    theme: theme === "dark" ? "github-dark" : "github-light",
  });
}
