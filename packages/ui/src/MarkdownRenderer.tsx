import { createEffect, createMemo, onCleanup } from "solid-js";
import createDOMPurify from "dompurify";
import { renderMarkdown } from "./markdown";
import { highlightCode } from "./shiki";
import type { ColorTheme } from "./appearance";
import "./MarkdownRenderer.css";

export interface MarkdownRendererProps {
  source: string;
  theme?: "dark" | "light";
  colorTheme?: ColorTheme;
  compact?: boolean;
  onLinkClick?: (href: string) => void;
}

let mermaidModule: Promise<typeof import("mermaid")> | undefined;
let mermaidId = 0;
const purifier = createDOMPurify(window);

export function MarkdownRenderer(props: MarkdownRendererProps) {
  let root!: HTMLDivElement;
  let version = 0;
  const parsed = createMemo(() => ({ ...renderMarkdown(props.source), theme: props.theme ?? "dark", colorTheme: props.colorTheme ?? "github" }));

  createEffect(() => {
    const current = parsed();
    const theme = current.theme;
    const colorTheme = current.colorTheme;
    const token = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    const currentVersion = ++version;
    const render = async () => {
      // Solid applies innerHTML before effects run.
      root.querySelectorAll<HTMLAnchorElement>("a[href]").forEach((anchor) => {
        anchor.target = "_blank";
        anchor.rel = "noopener noreferrer nofollow";
      });
      await Promise.all(current.blocks.slice(0, 30).map(async (block, index) => {
        const target = root.querySelector<HTMLElement>(`[data-quak-block="${index}"]`);
        if (!target) return;
        try {
          if (block.mermaid) {
            if (index >= 10 || block.code.length > 50_000) throw new Error("Diagram limit exceeded");
            mermaidModule ??= import("mermaid");
            const mermaid = (await mermaidModule).default;
            mermaid.initialize({ startOnLoad: false, securityLevel: "strict", theme: theme === "dark" ? "dark" : "default", htmlLabels: true, flowchart: { useMaxWidth: true }, themeVariables: { primaryColor: token("--surface-container-low"), primaryTextColor: token("--on-surface"), primaryBorderColor: token("--primary"), lineColor: token("--outline"), textColor: token("--on-surface") } });
            const { svg } = await mermaid.render(`quak-mermaid-${++mermaidId}`, block.code);
            if (currentVersion !== version) return;
            // Mermaid strict mode sanitizes user labels. A second SVG/HTML sanitizer
            // pass removes foreignObject label contents in WebKit and Chromium.
            target.innerHTML = svg;
            target.querySelectorAll<HTMLElement>("foreignObject *").forEach((label) => {
              label.style.color = token("--on-surface");
              label.style.opacity = "1";
              label.style.fontFamily = "Geist, Arial, sans-serif";
            });
          } else {
            let html: string;
            try {
              html = await highlightCode(block.code, block.language, theme, colorTheme);
            } catch {
              html = await highlightCode(block.code, "text", theme, colorTheme);
            }
            if (currentVersion !== version) return;
            const markedHtml = html.replace("<pre", `<pre data-quak-block="${index}"`);
            target.outerHTML = purifier.sanitize(markedHtml, { ADD_ATTR: ["data-quak-block"] });
          }
        } catch {
          if (currentVersion === version) {
            const fallback = document.createElement("pre");
            fallback.className = "markdown-render-error";
            fallback.textContent = block.code;
            target.replaceChildren(fallback);
          }
        }
      }));
    };
    void render();
  });

  onCleanup(() => { version++; });

  return <div
    ref={root}
    class={`markdown-body${props.compact ? " markdown-compact" : ""}`}
    innerHTML={parsed().html}
    onClick={(event) => {
      if (!props.onLinkClick) return;
      const anchor = (event.target as Element).closest("a");
      const href = anchor?.getAttribute("href");
      if (href && /^https?:\/\//i.test(href)) {
        event.preventDefault();
        props.onLinkClick(href);
      }
    }}
  />;
}
