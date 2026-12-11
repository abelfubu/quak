// @vitest-environment jsdom
import { cleanup, render, waitFor } from "@solidjs/testing-library";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { JsonPreview } from "./JsonPreview";

beforeEach(() => { document.documentElement.dataset.theme = "dark"; });
afterEach(cleanup);

describe("JsonPreview", () => {
  it("lazy-highlights keys, strings, numbers, booleans, and null", async () => {
    const { container } = render(() => (
      <JsonPreview value={{ name: "Ada", count: 2, active: true, missing: null }} />
    ));

    await waitFor(() => expect(container.querySelector(".shiki.github-dark")).not.toBeNull());
    expect(container.querySelector('.json-preview-shiki [style*="color:"]')?.textContent).toContain("{");
    expect(container.textContent).toContain('"name"');
    expect(container.textContent).toContain('"Ada"');
    expect(container.textContent).toContain("2");
    expect(container.textContent).toContain("true");
    expect(container.textContent).toContain("null");

    document.documentElement.dataset.theme = "light";
    await waitFor(() => expect(container.querySelector(".shiki.github-light")).not.toBeNull());
  });

  it("escapes JSON content instead of treating it as HTML", async () => {
    const payload = "</pre><img src=x onerror=alert(1)>";
    const { container } = render(() => <JsonPreview value={{ payload }} />);

    await waitFor(() => expect(container.querySelector(".shiki")).not.toBeNull());
    expect(container.querySelector("img")).toBeNull();
    expect(container.textContent).toContain(payload);
  });

  it("keeps very large values as lightweight plain text", () => {
    const { container } = render(() => <JsonPreview value={{ payload: "x".repeat(100_001) }} />);
    expect(container.querySelector(".json-preview-plain")).not.toBeNull();
    expect(container.querySelector(".shiki")).toBeNull();
  });
});
