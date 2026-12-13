import { describe, expect, it } from "vitest";
import {
  buildReviewFileTree,
  filterReviewFileTree,
  flattenReviewFileTree,
  reviewDirectoryIds,
  reviewSessionId,
  type ReviewFile,
  type ReviewDirectoryNode,
} from "./index";

const file = (path: string, status: ReviewFile["status"] = "modified"): ReviewFile => ({
  path,
  status,
  additions: 2,
  deletions: 1,
});

const directory = (nodes: ReturnType<typeof buildReviewFileTree>, name: string) =>
  nodes.find((node): node is ReviewDirectoryNode => node.kind === "directory" && node.name === name)!;

describe("review file tree", () => {
  it("builds nested directories, sorts directories before files, and aggregates status", () => {
    const nodes = buildReviewFileTree([
      file("src/components/Review.tsx", "added"),
      file("src/App.tsx"),
      file("README.md"),
    ]);
    expect(nodes.map((node) => `${node.kind}:${node.name}`)).toEqual([
      "directory:src",
      "file:README.md",
    ]);
    const src = directory(nodes, "src");
    expect(src.children.map((node) => node.name)).toEqual(["components", "App.tsx"]);
    expect(src.stats).toMatchObject({ fileCount: 2, additions: 4, deletions: 2 });
    expect(src.stats.byStatus.added).toBe(1);
    expect(src.stats.byStatus.modified).toBe(1);
  });

  it("keeps a rename at its new path and validates its old path", () => {
    const nodes = buildReviewFileTree([{ ...file("src/new.ts", "renamed"), oldPath: "src/old.ts" }]);
    expect(directory(nodes, "src").children[0]).toMatchObject({
      path: "src/new.ts",
      file: { oldPath: "src/old.ts", status: "renamed" },
    });
    expect(() => buildReviewFileTree([{ ...file("src/new.ts"), oldPath: "../old.ts" }])).toThrow(
      "Invalid review path",
    );
  });

  it("filters by path while retaining ancestors", () => {
    const nodes = buildReviewFileTree([
      file("src/components/Review.tsx"),
      file("src/components/Button.tsx"),
      file("tests/review.test.ts"),
    ]);
    const filtered = filterReviewFileTree(nodes, "review.tsx");
    expect(filtered).toHaveLength(1);
    expect(directory(filtered, "src").children).toHaveLength(1);
    expect(directory(directory(filtered, "src").children, "components").children[0]).toMatchObject({
      path: "src/components/Review.tsx",
    });
  });

  it("keeps the whole subtree when a directory matches", () => {
    const nodes = buildReviewFileTree([file("src/one.ts"), file("src/two.ts"), file("tests/one.ts")]);
    const filtered = filterReviewFileTree(nodes, "src");
    expect(filtered).toHaveLength(1);
    expect(filtered[0]).toBe(nodes[0]);
  });

  it("flattens only expanded directories for the shared Tree", () => {
    const nodes = buildReviewFileTree([file("src/components/Review.tsx"), file("README.md")]);
    const src = directory(nodes, "src");
    const collapsed = flattenReviewFileTree(nodes, new Set());
    expect(collapsed.map((entry) => entry.node.name)).toEqual(["src", "README.md"]);
    const all = flattenReviewFileTree(nodes, new Set(reviewDirectoryIds(nodes)));
    expect(all.map((entry) => `${entry.depth}:${entry.node.name}`)).toEqual([
      "0:src", "1:components", "2:Review.tsx", "0:README.md",
    ]);
    expect(collapsed[0].node.id).toBe(src.id);
  });

  it.each(["../secret", "/etc/passwd", "src/../secret", "src//file.ts", "", "./../secret"])(
    "rejects unsafe path %s",
    (path) => {
      expect(() => buildReviewFileTree([file(path)])).toThrow("Invalid review path");
    },
  );

  it("rejects duplicates and file/directory collisions", () => {
    expect(() => buildReviewFileTree([file("src/App.tsx"), file("src/App.tsx")])).toThrow(
      "Duplicate or conflicting",
    );
    expect(() => buildReviewFileTree([file("src"), file("src/App.tsx")])).toThrow(
      "file and directory",
    );
  });
});

describe("review identity", () => {
  it("is stable across refreshed head commits", () => {
    expect(reviewSessionId({ kind: "github", repo: "quak/app", pullRequest: 42 })).toBe(
      "github:quak/app#42",
    );
    expect(reviewSessionId({ kind: "agent", reviewId: "handoff-7" })).toBe("agent:handoff-7");
  });
});
