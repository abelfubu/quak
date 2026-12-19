import type { HighlighterCore, LanguageInput } from "shiki/core";
import type { ColorTheme } from "./appearance";

export type MarkdownTheme = "dark" | "light";

let highlighterPromise: Promise<HighlighterCore> | undefined;

export function shikiThemeName(theme: MarkdownTheme, colorTheme: ColorTheme = "github"): string {
  if (colorTheme === "tokyo-night") return theme === "dark" ? "tokyo-night" : "github-light";
  if (colorTheme === "catppuccin") return theme === "dark" ? "catppuccin-mocha" : "catppuccin-latte";
  if (colorTheme === "gruvbox") return theme === "dark" ? "gruvbox-dark-medium" : "gruvbox-light-medium";
  return theme === "dark" ? "github-dark" : "github-light";
}

function getHighlighter() {
  highlighterPromise ??= (async () => {
    const [core, engine, ...themes] = await Promise.all([
      import("shiki/core"),
      import("shiki/engine/javascript"),
      import("@shikijs/themes/github-dark"),
      import("@shikijs/themes/github-light"),
      import("@shikijs/themes/tokyo-night"),
      import("@shikijs/themes/catppuccin-mocha"),
      import("@shikijs/themes/catppuccin-latte"),
      import("@shikijs/themes/gruvbox-dark-medium"),
      import("@shikijs/themes/gruvbox-light-medium"),
    ]);
    return core.createHighlighterCore({
      themes: themes.map((theme) => theme.default),
      langs: [],
      engine: engine.createJavaScriptRegexEngine(),
    });
  })();
  return highlighterPromise;
}

/** Highlight one fenced block without Shiki's default WASM engine. */
export async function highlightCode(source: string, language: string, theme: MarkdownTheme, colorTheme: ColorTheme = "github") {
  const [highlighter, languages] = await Promise.all([getHighlighter(), import("shiki/langs")]);
  const requested = (language || "text").toLowerCase();
  const loader = (languages.bundledLanguages as Record<string, LanguageInput | undefined>)[requested];
  const lang = loader ? requested : "text";
  if (loader) await highlighter.loadLanguage(loader);
  return highlighter.codeToHtml(source, { lang, theme: shikiThemeName(theme, colorTheme) });
}
