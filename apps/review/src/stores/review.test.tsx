// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import type { ReviewProvider, ReviewSession } from "@quak/review-core";
import { createReviewWorkspace, REVIEW_COMMENTS_STORAGE_KEY } from "./review";

const session: ReviewSession = {
  id: "github:cli/cli#1",
  title: "Fixture",
  source: { kind: "github", repo: "cli/cli", pullRequest: 1 },
  base: { sha: "main", label: "main" },
  head: { sha: "head", label: "head" },
  files: [{ path: "src/App.tsx", status: "modified", additions: 1, deletions: 0 }],
  comments: [],
  capabilities: { approve: false, requestChanges: false, submitComments: false },
};

const provider: ReviewProvider = {
  load: async () => session,
  refresh: async () => session,
  loadFileDiff: async (_session, file) => ({ file, oldText: null, newText: null }),
  submit: async () => { throw new Error("Not implemented"); },
};

describe("pending line comments", () => {
  beforeEach(() => localStorage.clear());

  it("adds, edits, deletes, and reloads persisted comments", async () => {
    const store = createReviewWorkspace(provider);
    await store.openGithub("cli/cli", 1);
    const anchor = { path: "src/App.tsx", side: "RIGHT", line: 12 } as const;

    store.startComment(anchor);
    store.setCommentBody("  Keep this explanation.  ");
    store.saveComment();

    const comment = store.active()!.comments[0];
    expect(comment).toMatchObject({ ...anchor, body: "Keep this explanation.", state: "pending" });
    expect(store.active()!.commentTarget).toBeNull();

    store.editComment(comment.id);
    store.setCommentBody("Updated explanation");
    store.saveComment();
    expect(store.active()!.comments).toHaveLength(1);
    expect(store.active()!.comments[0].body).toBe("Updated explanation");

    const reloaded = createReviewWorkspace(provider);
    await reloaded.openGithub("cli/cli", 1);
    expect(reloaded.active()!.comments).toEqual(store.active()!.comments);

    reloaded.deleteComment(comment.id);
    expect(reloaded.active()!.comments).toEqual([]);
    expect(JSON.parse(localStorage.getItem(REVIEW_COMMENTS_STORAGE_KEY)!)[session.id]).toEqual([]);
  });

  it("extends backwards and saves a normalized multi-line anchor", async () => {
    const store = createReviewWorkspace(provider);
    await store.openGithub("cli/cli", 1);
    store.selectLine({ path: "src/App.tsx", side: "RIGHT", line: 8 });
    store.startComment();
    store.selectLine({ path: "src/App.tsx", side: "RIGHT", line: 3 }, true);
    expect(store.active()!.selectedLine).toMatchObject({ line: 3, startLine: 8 });
    expect(store.active()!.commentTarget).toMatchObject({ line: 8, startLine: 3 });

    store.setCommentBody("Range comment");
    store.saveComment();
    expect(store.active()!.comments[0]).toMatchObject({ line: 8, startLine: 3, startSide: "RIGHT" });

    store.selectLine({ path: "src/App.tsx", side: "LEFT", line: 4 }, true);
    expect(store.active()!.selectedLine).toEqual({ path: "src/App.tsx", side: "LEFT", line: 4 });
  });

  it("ignores malformed storage and does not save an empty draft", async () => {
    localStorage.setItem(REVIEW_COMMENTS_STORAGE_KEY, JSON.stringify({
      [session.id]: [null, { id: "bad" }, { id: "bad-range", body: "x", path: "src/App.tsx", side: "RIGHT", line: 2, startLine: 0, state: "pending" }],
    }));
    const store = createReviewWorkspace(provider);
    await store.openGithub("cli/cli", 1);
    expect(store.active()!.comments).toEqual([]);

    store.startComment({ path: "src/App.tsx", side: "LEFT", line: 3 });
    store.setCommentBody("   ");
    store.saveComment();
    expect(store.active()!.comments).toEqual([]);
    expect(store.active()!.commentTarget).toMatchObject({ side: "LEFT", line: 3 });
  });
});
