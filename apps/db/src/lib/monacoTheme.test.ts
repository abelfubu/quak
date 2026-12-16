import { describe, expect, it } from "vitest";
import { normalizeMonacoColor } from "./monacoTheme";

describe("normalizeMonacoColor", () => {
  it("expands shorthand light-theme colors for Monaco", () => {
    expect(normalizeMonacoColor("#fff", "#000000")).toBe("#ffffff");
    expect(normalizeMonacoColor("#abcd", "#000000")).toBe("#aabbccdd");
  });

  it("keeps full colors and falls back for unresolved CSS values", () => {
    expect(normalizeMonacoColor("#c2410c", "#000000")).toBe("#c2410c");
    expect(normalizeMonacoColor("var(--surface)", "#0a0e14")).toBe("#0a0e14");
    expect(normalizeMonacoColor("", "#fff")).toBe("#ffffff");
  });
});
