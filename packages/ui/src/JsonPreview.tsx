import { createEffect, createMemo, createSignal, onCleanup, onMount, Show } from "solid-js";
import { isColorTheme, type ColorTheme } from "./appearance";
import { highlightCode, type MarkdownTheme } from "./shiki";
import "./JsonPreview.css";

const MAX_HIGHLIGHT_CHARS = 100_000;
const MAX_CACHE_ENTRIES = 24;
const htmlCache = new Map<string, string>();

function activeTheme(): { mode: MarkdownTheme; colorTheme: ColorTheme } {
  const root = document.documentElement;
  return {
    mode: root.dataset.theme === "light" ? "light" : "dark",
    colorTheme: isColorTheme(root.dataset.colorTheme) ? root.dataset.colorTheme : "github",
  };
}

async function highlight(source: string, mode: MarkdownTheme, colorTheme: ColorTheme) {
  const cacheKey = `${colorTheme}:${mode}:${source}`;
  const cached = htmlCache.get(cacheKey);
  if (cached) return cached;
  const html = await highlightCode(source, "json", mode, colorTheme);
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
  const [theme, setTheme] = createSignal(activeTheme());
  let request = 0;
  onMount(() => {
    const observer = new MutationObserver(() => setTheme(activeTheme()));
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "data-color-theme"] });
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
    const active = theme();
    const cacheKey = `${active.colorTheme}:${active.mode}:${text}`;
    const id = ++request;
    setHtml(htmlCache.get(cacheKey) ?? "");
    if (text.length > MAX_HIGHLIGHT_CHARS) return;
    void highlight(text, active.mode, active.colorTheme)
      .then((rendered) => { if (id === request) setHtml(rendered); })
      .catch(() => { if (id === request) setHtml(""); });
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
