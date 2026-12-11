import { createEffect, createMemo, createSignal, onCleanup, onMount, Show } from "solid-js";
import type { HighlighterCore } from "shiki/core";
import "./JsonPreview.css";

const MAX_HIGHLIGHT_CHARS = 100_000;
const MAX_CACHE_ENTRIES = 24;
const htmlCache = new Map<string, string>();
let highlighterPromise: Promise<HighlighterCore> | undefined;
type GithubTheme = "github-dark" | "github-light";

/** Load Shiki and the GitHub themes only when JSON/JSONB is inspected. */
function getHighlighter() {
  highlighterPromise ??= (async () => {
    const [core, engine, grammar, githubDark, githubLight] = await Promise.all([
      import("shiki/core"),
      import("shiki/engine/javascript"),
      import("shiki/langs/json.mjs"),
      import("@shikijs/themes/github-dark"),
      import("@shikijs/themes/github-light"),
    ]);
    return core.createHighlighterCore({
      themes: [githubDark.default, githubLight.default],
      langs: [grammar.default],
      engine: engine.createJavaScriptRegexEngine(),
    });
  })();
  return highlighterPromise;
}

async function highlight(source: string, theme: GithubTheme) {
  const cacheKey = `${theme}:${source}`;
  const cached = htmlCache.get(cacheKey);
  if (cached) return cached;
  const highlighter = await getHighlighter();
  const html = highlighter.codeToHtml(source, { lang: "json", theme });
  if (htmlCache.size >= MAX_CACHE_ENTRIES) htmlCache.delete(htmlCache.keys().next().value!);
  htmlCache.set(cacheKey, html);
  return html;
}

export interface JsonPreviewProps {
  value: unknown;
}

/** Read-only JSON renderer. Editing stays in Monaco; grid cells stay plain text. */
export function JsonPreview(props: JsonPreviewProps) {
  const [html, setHtml] = createSignal("");
  const [theme, setTheme] = createSignal<GithubTheme>(
    document.documentElement.dataset.theme === "light" ? "github-light" : "github-dark",
  );
  let request = 0;
  onMount(() => {
    const observer = new MutationObserver(() => {
      setTheme(document.documentElement.dataset.theme === "light" ? "github-light" : "github-dark");
    });
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    onCleanup(() => observer.disconnect());
  });
  const source = createMemo(() => {
    try {
      return JSON.stringify(props.value, null, 2) ?? String(props.value);
    } catch {
      return String(props.value);
    }
  });

  createEffect(() => {
    const text = source();
    const activeTheme = theme();
    const id = ++request;
    setHtml(htmlCache.get(`${activeTheme}:${text}`) ?? "");
    if (text.length > MAX_HIGHLIGHT_CHARS) return;
    void highlight(text, activeTheme)
      .then((rendered) => {
        if (id === request) setHtml(rendered);
      })
      .catch(() => {
        // The plain, escaped JSON remains visible if highlighting is unavailable.
        if (id === request) setHtml("");
      });
  });
  onCleanup(() => { request += 1; });

  return (
    <div class="json-preview" aria-label="JSON value">
      <Show when={html()} fallback={<pre class="json-preview-plain">{source()}</pre>}>
        {(rendered) => <div class="json-preview-shiki" innerHTML={rendered()} />}
      </Show>
    </div>
  );
}
