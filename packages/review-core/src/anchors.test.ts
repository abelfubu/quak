import { describe, expect, it } from "vitest";
import { commentAnchorIncludes, normalizeCommentAnchor } from "./anchors";

describe("comment anchors", () => {
  it("normalizes reversed ranges and omits redundant single-line fields", () => {
    expect(normalizeCommentAnchor({ path: "a.ts", side: "RIGHT", line: 3, startLine: 8 }))
      .toEqual({ path: "a.ts", side: "RIGHT", line: 8, startLine: 3, startSide: "RIGHT" });
    expect(normalizeCommentAnchor({ path: "a.ts", side: "RIGHT", line: 3, startLine: 3 }))
      .toEqual({ path: "a.ts", side: "RIGHT", line: 3, startLine: undefined, startSide: undefined });
  });

  it("matches every line in the range on the same side only", () => {
    const anchor = { path: "a.ts", side: "RIGHT", line: 3, startLine: 8 } as const;
    expect(commentAnchorIncludes(anchor, "a.ts", "RIGHT", 5)).toBe(true);
    expect(commentAnchorIncludes(anchor, "a.ts", "RIGHT", 9)).toBe(false);
    expect(commentAnchorIncludes(anchor, "a.ts", "LEFT", 5)).toBe(false);
    expect(commentAnchorIncludes(anchor, "b.ts", "RIGHT", 5)).toBe(false);
  });
});
