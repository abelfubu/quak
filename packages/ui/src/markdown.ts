import { marked, Renderer } from "marked";
import createDOMPurify from "dompurify";

const purifier = createDOMPurify(window);

export interface MarkdownCodeBlock {
  code: string;
  language: string;
  mermaid: boolean;
}

export interface RenderedMarkdown {
  html: string;
  blocks: MarkdownCodeBlock[];
}

const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (char) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
}[char]!));

/** Parse GFM and sanitize all authored HTML before it reaches the DOM. */
export function renderMarkdown(source: string): RenderedMarkdown {
  const blocks: MarkdownCodeBlock[] = [];
  const renderer = new Renderer();
  renderer.code = ({ text, lang }) => {
    const language = (lang || "text").trim().split(/\s+/)[0].toLowerCase();
    const mermaid = language === "mermaid";
    const index = blocks.push({ code: text, language, mermaid }) - 1;
    if (mermaid) return `<div class="markdown-mermaid" data-quak-block="${index}"><pre>${escapeHtml(text)}</pre></div>`;
    return `<pre class="markdown-code" data-quak-block="${index}"><code>${escapeHtml(text)}</code></pre>`;
  };
  const parsed = marked.parse(source.slice(0, 200_000), {
    gfm: true,
    breaks: false,
    async: false,
    renderer,
  });
  return {
    html: purifier.sanitize(parsed, { USE_PROFILES: { html: true }, ADD_ATTR: ["data-quak-block"] }),
    blocks,
  };
}
