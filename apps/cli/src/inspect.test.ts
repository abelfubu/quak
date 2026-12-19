import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { parseInspectArgs, readLocalReview, reviewDiff, reviewFiles, reviewSummary } from "./inspect.js";

const roots: string[] = [];
function setup() {
  const root = mkdtempSync(join(tmpdir(), "quak-inspect-"));
  roots.push(root);
  const directory = join(root, "reviews");
  mkdirSync(directory, { recursive: true });
  const artifact = {
    id: "agent:demo", source: { kind: "agent", reviewId: "demo" },
    files: [{ path: "src/a.ts", status: "modified", additions: 3, deletions: 1, patch: "@@ -1 +1,3 @@\n-old\n+new\n+two\n+three\n" }, { path: "README.md", additions: 1, deletions: 0, patch: "@@ -0,0 +1 @@\n+docs\n" }],
  };
  writeFileSync(join(directory, "demo.json"), JSON.stringify(artifact));
  return { env: { HOME: root, QUAK_REVIEW_DIR: directory }, artifact };
}
afterEach(() => { while (roots.length) rmSync(roots.pop()!, { recursive: true, force: true }); });

describe("compact review inspection", () => {
  it("requires a file for diff and validates IDs", () => {
    expect(parseInspectArgs(["demo", "--file", "src/a.ts"], true)).toEqual({ id: "demo", file: "src/a.ts" });
    expect(() => parseInspectArgs(["demo"], true)).toThrow("requires --file");
    expect(() => parseInspectArgs(["../bad"])).toThrow("Invalid review ID");
  });

  it("summarizes and lists files without returning patches", () => {
    const { env } = setup();
    const artifact = readLocalReview("demo", env);
    expect(reviewSummary(artifact)).toContain("2 files, +4 -1");
    expect(reviewSummary(artifact)).not.toContain("@@");
    expect(reviewFiles(artifact)).toContain("src/a.ts +3 -1 modified");
    expect(reviewFiles(artifact)).not.toContain("@@");
  });

  it("returns only the requested file patch", () => {
    const { env } = setup();
    const artifact = readLocalReview("demo", env);
    expect(reviewDiff(artifact, "src/a.ts")).toContain("+two");
    expect(reviewDiff(artifact, "src/a.ts")).not.toContain("+docs");
    expect(() => reviewDiff(artifact, "missing.ts")).toThrow("No patch found");
  });
});
