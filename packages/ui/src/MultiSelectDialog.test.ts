// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { filterOptions, normalizeOption, shouldInsertOptionSpace } from "./MultiSelectDialog";

const options = ["needs review", "Needs-analysis", "Café", "fprod", "fp-runner"];

describe("multi-select option filtering", () => {
  it("matches case, diacritics, whitespace, and substrings like old gh-inbox", () => {
    expect(filterOptions(options, "NEEDS")).toEqual(["needs review", "Needs-analysis"]);
    expect(filterOptions(options, "cafe")).toEqual(["Café"]);
    expect(filterOptions(options, "  needs   rev ")).toEqual(["needs review"]);
    expect(filterOptions(options, "fpr")).toEqual(["fprod"]);
    expect(normalizeOption("  Café   au   lait ")).toBe("cafe au lait");
  });

  it("uses Space for multi-word search only when it continues an option", () => {
    expect(shouldInsertOptionSpace(options, "needs")).toBe(true);
    expect(shouldInsertOptionSpace(["Status: needs review"], "needs")).toBe(true);
    expect(shouldInsertOptionSpace(options, "fpr")).toBe(false);
    expect(shouldInsertOptionSpace(options, "needs ")).toBe(false);
  });
});
