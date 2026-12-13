import { describe, expect, it } from "vitest";
import { rowIndexAt, rowOffsets, virtualRowRange } from "./virtualRows";

describe("virtualRows", () => {
  it("keeps the rendered window bounded for large diffs", () => {
    const offsets = rowOffsets(Array.from({ length: 1000 }, () => 24));
    const range = virtualRowRange(offsets, 12000, 600);
    expect(range.end - range.start).toBeLessThan(50);
    expect(range.top).toBe(12000 - 8 * 24);
    expect(range.bottom).toBe(24000 - range.top - (range.end - range.start) * 24);
    expect(rowIndexAt(offsets, 12000)).toBe(500);
  });

  it("uses measured comment-thread heights and supports empty input", () => {
    const offsets = rowOffsets([24, 200, 24]);
    expect(virtualRowRange(offsets, 100, 100, 0)).toMatchObject({ start: 1, end: 2, top: 24, bottom: 24, total: 248 });
    expect(virtualRowRange([], 0, 600)).toEqual({ start: 0, end: 0, top: 0, bottom: 0, total: 0 });
  });
});
