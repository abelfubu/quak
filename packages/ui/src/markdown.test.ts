// @vitest-environment jsdom
import { describe, it, expect } from "vitest";
import { renderMarkdown } from "./markdown";

describe("GitHub-style Markdown", () => {
  it("renders GFM tables, task lists, and safe inline HTML", () => {
    const rendered = renderMarkdown("# Title\n\n- [x] Done\n\n| A | B |\n|---|---|\n| 1 | 2 |\n\n~~Old~~ <strong>Safe</strong>");
    expect(rendered.html).toContain("<h1>Title</h1>");
    expect(rendered.html).toContain("<table>");
    expect(rendered.html).toContain('type="checkbox"');
    expect(rendered.html).toContain("<del>Old</del>");
    expect(rendered.html).toContain("<strong>Safe</strong>");
  });

  it("sanitizes scripts, event handlers, and unsafe links", () => {
    const rendered = renderMarkdown('<script>window.XSS = true</script><img src="x" onerror="window.XSS=true">[bad](javascript:alert(1))');
    expect(rendered.html).not.toContain("<script");
    expect(rendered.html).not.toContain("onerror");
    expect(rendered.html).not.toContain('href="javascript:');
  });

  it("defers syntax highlighting and Mermaid without executing Markdown HTML", () => {
    const rendered = renderMarkdown('```ts\nconst answer: number = 42;\n```\n```mermaid\ngraph TD; A --> B;\n```');
    expect(rendered.blocks.map((block) => block.language)).toEqual(["ts", "mermaid"]);
    expect(rendered.html).toContain('data-quak-block="0"');
    expect(rendered.html).toContain('data-quak-block="1"');
    expect(rendered.html).not.toContain('<pre class="language-mermaid"');
  });
});
