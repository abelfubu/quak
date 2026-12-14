import { describe, expect, it } from "vitest";
import { buildCommentReplyTree } from "./threads";
import type { ReviewComment } from "./types";

const comment = (id: string, parentId?: string): ReviewComment => ({
  id, parentId, path: "src/a.ts", side: "RIGHT", line: 1, body: id, state: "submitted",
});

describe("buildCommentReplyTree", () => {
  it("nests replies in stable order", () => {
    const roots = buildCommentReplyTree([comment("root"), comment("child", "root"), comment("grandchild", "child"), comment("second", "root")]);
    expect(roots.map((node) => node.comment.id)).toEqual(["root"]);
    expect(roots[0].children.map((node) => node.comment.id)).toEqual(["child", "second"]);
    expect(roots[0].children[0].children[0].comment.id).toBe("grandchild");
  });

  it("keeps replies whose parent is missing", () => {
    const roots = buildCommentReplyTree([comment("orphan", "deleted")]);
    expect(roots[0].comment.id).toBe("orphan");
  });
});
