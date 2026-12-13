import { describe, expect, it } from "vitest";
import type { ReviewComment, ReviewFile } from "@quak/review-core";
import { remapPendingComments } from "./remapComments";

const patch = (start: number, lines: string[]) => `@@ -1,${lines.length} +${start},${lines.length} @@\n${lines.map((line) => ` ${line}`).join("\n")}`;
const comment = (anchor: Partial<ReviewComment> = {}): ReviewComment => ({
  id: "local", path: "src/a.ts", side: "RIGHT", line: 2, body: "Keep", state: "pending", ...anchor,
});
const file = (_text: string, lines: string[], extra: Partial<ReviewFile> = {}): ReviewFile => ({
  path: "src/a.ts", status: "modified", additions: 1, deletions: 1, patch: patch(1, lines), ...extra,
});

describe("remapPendingComments", () => {
  it("keeps an exact unchanged line and clears an earlier stale marker", () => {
    expect(remapPendingComments([comment({ stale: true })], [file("src/a.ts", ["one", "two"])], [file("src/a.ts", ["one", "two"])])).toMatchObject([
      { line: 2, stale: undefined },
    ]);
  });

  it("moves a uniquely matched line and keeps its body", () => {
    expect(remapPendingComments([comment()], [file("src/a.ts", ["one", "target", "three"])], [file("src/a.ts", ["zero", "one", "two", "target"])])).toMatchObject([
      { line: 4, body: "Keep", stale: undefined },
    ]);
  });

  it("marks missing and duplicate lines stale without guessing", () => {
    const oldFiles = [file("src/a.ts", ["one", "target", "three"])];
    expect(remapPendingComments([comment()], oldFiles, [file("src/a.ts", ["one", "two"])])).toMatchObject([{ stale: true, body: "Keep" }]);
    expect(remapPendingComments([comment()], oldFiles, [file("src/a.ts", ["target", "other", "target"])])).toMatchObject([{ stale: true, body: "Keep" }]);
  });

  it("marks a changed line at the same number stale", () => {
    expect(remapPendingComments([comment()], [file("src/a.ts", ["one", "old"])], [file("src/a.ts", ["one", "new"])])).toMatchObject([{ stale: true }]);
  });

  it("remaps both ends of a same-side range and preserves startSide", () => {
    const oldFiles = [file("src/a.ts", ["zero", "start", "middle", "other", "target", "end"])];
    const newFiles = [file("src/a.ts", ["zero", "new", "start", "middle", "other", "another", "target", "end"])];
    expect(remapPendingComments([comment({ line: 5, startLine: 2, startSide: "RIGHT" })], oldFiles, newFiles)).toMatchObject([
      { line: 7, startLine: 3, startSide: "RIGHT", stale: undefined },
    ]);
  });

  it("remaps a renamed file and never changes submitted state", () => {
    const submitted = comment({ id: "remote", state: "submitted", line: 1 });
    const result = remapPendingComments(
      [comment(), submitted],
      [file("src/a.ts", ["one", "target"])],
      [file("src/a.ts", ["zero", "one", "target"], { path: "src/b.ts", oldPath: "src/a.ts", status: "renamed" })],
    );
    expect(result[0]).toMatchObject({ path: "src/b.ts", line: 3, stale: undefined });
    expect(result[1]).toEqual(submitted);
  });
});
