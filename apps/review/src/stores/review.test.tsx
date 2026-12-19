// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ReviewComment, ReviewFileDiff, ReviewProvider, ReviewSession, ReviewSource } from "@quak/review-core";
import { createReviewWorkspace, REVIEW_COMMENTS_STORAGE_KEY, REVIEW_DRAFTS_STORAGE_KEY, REVIEW_WORKSPACE_STORAGE_KEY } from "./review";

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

  it("remaps pending comments after refresh and blocks stale submission", async () => {
    const oldPatch = "@@ -1,2 +1,2 @@\n one\n target";
    const movedPatch = "@@ -1,4 +1,4 @@\n zero\n one\n two\n target";
    const removedPatch = "@@ -1,2 +1,2 @@\n one\n other";
    const refreshed = (patch: string, sha: string): ReviewSession => ({
      ...session, head: { sha, label: "head" }, files: [{ ...session.files[0], patch }],
    });
    const loadFileDiff = vi.fn<ReviewProvider["loadFileDiff"]>().mockImplementation(async (current, file) => ({
      file, oldText: null, newText: null, patch: current.head.sha === "old" ? oldPatch : current.head.sha === "moved" ? movedPatch : removedPatch,
    }));
    const refresh = vi.fn<ReviewProvider["refresh"]>().mockResolvedValueOnce(refreshed(movedPatch, "moved"));
    const submit = vi.fn<ReviewProvider["submit"]>().mockResolvedValue({ id: "review", url: "https://example.com/review" });
    const store = createReviewWorkspace({ ...provider, load: async () => refreshed(oldPatch, "old"), loadFileDiff, refresh, submit });
    await store.openGithub("cli/cli", 1);
    await store.loadDiff();
    store.startComment({ path: "src/App.tsx", side: "RIGHT", line: 2 });
    store.setCommentBody("Follow the target");
    store.saveComment();

    await expect(store.refreshActive()).resolves.toBe(true);
    expect(store.active()?.comments[0]).toMatchObject({ line: 4, stale: undefined, body: "Follow the target" });

    refresh.mockResolvedValueOnce(refreshed(removedPatch, "removed"));
    await expect(store.refreshActive()).resolves.toBe(true);
    expect(store.active()?.comments[0]).toMatchObject({ stale: true, body: "Follow the target" });
    await expect(store.submitReview("", "comment")).resolves.toBe(false);
    expect(submit).not.toHaveBeenCalled();
    expect(store.active()?.submissionError).toContain("updated line");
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

  it("persists and clamps the file sidebar width", async () => {
    const store = createReviewWorkspace(provider);
    expect(store.state.fileSidebarWidth).toBe(340);
    store.setFileSidebarWidth(412);
    await vi.waitFor(() => expect(JSON.parse(localStorage.getItem("quak.review.workspace.v1")!).fileSidebarWidth).toBe(412));
    store.setFileSidebarWidth(10000);
    expect(store.state.fileSidebarWidth).toBe(560);
    store.setFileSidebarWidth(1);
    expect(store.state.fileSidebarWidth).toBe(200);
    await vi.waitFor(() => expect(JSON.parse(localStorage.getItem(REVIEW_WORKSPACE_STORAGE_KEY)!).fileSidebarWidth).toBe(200));
    expect(createReviewWorkspace(provider).state.fileSidebarWidth).toBe(200);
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

describe("diff request identity", () => {
  beforeEach(() => localStorage.clear());

  it("rejects an older diff after a newer file selection", async () => {
    let resolveFirst!: (diff: ReviewFileDiff) => void;
    let resolveSecond!: (diff: ReviewFileDiff) => void;
    const loadFileDiff = vi.fn<ReviewProvider["loadFileDiff"]>().mockImplementation((_session, file) => new Promise((resolve) => {
      if (file.path === "README.md") resolveFirst = resolve;
      else resolveSecond = resolve;
    }));
    const readme = { path: "README.md", status: "modified" as const, additions: 1, deletions: 0 };
    const load = vi.fn<ReviewProvider["load"]>().mockResolvedValue({ ...session, files: [...session.files, readme] });
    const store = createReviewWorkspace({ ...provider, load, loadFileDiff });
    await store.openGithub("cli/cli", 1);
    store.selectFile("README.md");
    const stale = store.loadDiff();
    store.selectFile("src/App.tsx");
    const current = store.loadDiff();
    await vi.waitFor(() => expect(loadFileDiff).toHaveBeenCalledTimes(2));
    resolveFirst({ file: readme, oldText: null, newText: null, patch: "old" });
    await expect(stale).rejects.toMatchObject({ name: "AbortError" });
    resolveSecond({ file: session.files[0], oldText: null, newText: null, patch: "new" });
    await expect(current).resolves.toMatchObject({ patch: "new" });
  });
});

describe("agent deep links", () => {
  beforeEach(() => localStorage.clear());

  it("opens an agent handoff in the shared workspace", async () => {
    const agentSession: ReviewSession = {
      ...session, id: "agent:demo", title: "Agent handoff",
      source: { kind: "agent", reviewId: "demo", origin: "quak", title: "Agent task" },
    };
    const load = vi.fn<ReviewProvider["load"]>().mockResolvedValue(agentSession);
    const store = createReviewWorkspace({ ...provider, load });
    await store.openDeepLink("quak://review/open?source=agent&review=demo&origin=quak&title=Agent%20task");
    expect(load).toHaveBeenCalledWith({ kind: "agent", reviewId: "demo", origin: "quak", title: "Agent task" });
    expect(store.active()).toMatchObject({ id: "agent:demo", status: "ready", session: agentSession });
    await store.openDeepLink("quak://review/open?source=agent&review=demo&origin=quak&title=Renamed%20task");
    expect(store.active()?.session?.title).toBe("Renamed task");
    expect(store.state.tabs).toHaveLength(1);
  });

  it("restores the active workspace and unsaved comment editor", async () => {
    const agentSession: ReviewSession = {
      ...session, id: "agent:demo", title: "Agent handoff",
      source: { kind: "agent", reviewId: "demo", origin: "quak" },
    };
    const load = vi.fn<ReviewProvider["load"]>().mockResolvedValue(agentSession);
    const store = createReviewWorkspace({ ...provider, load });
    await store.openAgent("demo", "quak");
    store.setMode("unified");
    store.toggleInspector();
    store.startComment({ path: "src/App.tsx", side: "RIGHT", line: 2 });
    store.setCommentBody("Unsaved after restart");
    await vi.waitFor(() => expect(localStorage.getItem(REVIEW_DRAFTS_STORAGE_KEY)).toContain("Unsaved after restart"));

    const restored = createReviewWorkspace({ ...provider, load });
    restored.restore();
    await vi.waitFor(() => expect(restored.active()?.status).toBe("ready"));
    expect(restored.active()).toMatchObject({
      id: "agent:demo", mode: "unified", inspector: true,
      commentBody: "Unsaved after restart", commentTarget: expect.objectContaining({ line: 2 }),
    });
  });

  it("keeps in-progress comments isolated when switching and restoring tabs", async () => {
    const load = vi.fn<ReviewProvider["load"]>().mockImplementation(async (source) => ({
      ...session,
      id: source.kind === "agent" ? `agent:${source.reviewId}` : session.id,
      source,
    }));
    const store = createReviewWorkspace({ ...provider, load });
    await store.openAgent("demo", "quak");
    store.startComment({ path: "src/App.tsx", side: "RIGHT", line: 2 });
    store.setCommentBody("Draft for demo");
    await vi.waitFor(() => expect(localStorage.getItem(REVIEW_DRAFTS_STORAGE_KEY)).toContain("Draft for demo"));

    await store.openAgent("other", "quak");
    store.startComment({ path: "src/App.tsx", side: "RIGHT", line: 3 });
    store.setCommentBody("Draft for other");
    await vi.waitFor(() => expect(localStorage.getItem(REVIEW_DRAFTS_STORAGE_KEY)).toContain("Draft for other"));
    store.activate("agent:demo");
    expect(store.active()?.commentBody).toBe("Draft for demo");
    store.activate("agent:other");
    expect(store.active()?.commentBody).toBe("Draft for other");

    const restored = createReviewWorkspace({ ...provider, load });
    restored.restore();
    await vi.waitFor(() => expect(restored.state.tabs.every((tab) => tab.status === "ready")).toBe(true));
    expect(restored.active()).toMatchObject({ id: "agent:other", commentBody: "Draft for other" });
    restored.activate("agent:demo");
    expect(restored.active()?.commentBody).toBe("Draft for demo");
    expect(localStorage.getItem(REVIEW_WORKSPACE_STORAGE_KEY)).not.toContain("Draft for");

    restored.cancelComment();
    await vi.waitFor(() => expect(localStorage.getItem(REVIEW_DRAFTS_STORAGE_KEY)).not.toContain("Draft for demo"));
    expect(localStorage.getItem(REVIEW_DRAFTS_STORAGE_KEY)).toContain("Draft for other");
  });

  it("ignores stale loads and refreshes after a tab is closed and reopened", async () => {
    let resolveOld!: (session: ReviewSession) => void;
    const oldSession = { ...session, id: "agent:demo", title: "Old", source: { kind: "agent", reviewId: "demo" } as const };
    const newSession = { ...oldSession, title: "New" };
    const load = vi.fn<ReviewProvider["load"]>()
      .mockImplementationOnce(() => new Promise((resolve) => { resolveOld = resolve; }))
      .mockResolvedValueOnce(newSession);
    let resolveRefresh!: (session: ReviewSession) => void;
    const refresh = vi.fn<ReviewProvider["refresh"]>().mockImplementation(() => new Promise((resolve) => { resolveRefresh = resolve; }));
    const store = createReviewWorkspace({ ...provider, load, refresh });

    const oldOpen = store.openAgent("demo");
    store.close("agent:demo");
    const reopened = store.openAgent("demo");
    await reopened;
    resolveOld(oldSession);
    await oldOpen;
    expect(store.active()?.session?.title).toBe("New");

    const refreshing = store.refreshActive();
    store.close("agent:demo");
    load.mockResolvedValue({ ...newSession, title: "Latest" });
    await store.openAgent("demo");
    resolveRefresh({ ...newSession, title: "Stale refresh" });
    await expect(refreshing).resolves.toBe(false);
    expect(store.active()?.session?.title).toBe("Latest");
    expect(store.active()?.refreshing).toBeFalsy();
  });

  it("retries a failed handoff when the same deep link is opened again", async () => {
    const agentSession: ReviewSession = {
      ...session, id: "agent:demo", title: "Agent handoff",
      source: { kind: "agent", reviewId: "demo", origin: "quak" },
    };
    const load = vi.fn<ReviewProvider["load"]>()
      .mockRejectedValueOnce(new Error("Handoff is not ready"))
      .mockResolvedValueOnce(agentSession);
    const store = createReviewWorkspace({ ...provider, load });
    const url = "quak://review/open?source=agent&review=demo&origin=quak";
    await store.openDeepLink(url);
    expect(store.active()).toMatchObject({ status: "error", error: "Handoff is not ready" });
    await store.openDeepLink(url);
    expect(load).toHaveBeenCalledTimes(2);
    expect(store.active()).toMatchObject({ id: "agent:demo", status: "ready", session: agentSession });
  });
});

describe("review refresh", () => {
  beforeEach(() => localStorage.clear());

  it("reloads a changed handoff without losing drafts, editor state, or viewed files", async () => {
    const source: ReviewSource = { kind: "agent", reviewId: "demo", origin: "quak" };
    const agentSession: ReviewSession = { ...session, id: "agent:demo", source };
    let current = agentSession;
    const refreshed: ReviewSession = { ...agentSession, title: "Updated handoff", files: [...agentSession.files, { path: "src/new.ts", status: "added", additions: 2, deletions: 0 }] };
    const load = vi.fn<ReviewProvider["load"]>().mockImplementation(async () => current);
    const refresh = vi.fn<ReviewProvider["refresh"]>().mockImplementation(async () => current);
    const store = createReviewWorkspace({ ...provider, load, refresh });
    await store.openDeepLink("quak://review/open?source=agent&review=demo&origin=quak");
    store.toggleViewed();
    store.startComment({ path: "src/App.tsx", side: "RIGHT", line: 2 });
    store.setCommentBody("Pending draft");
    await store.saveComment();
    store.startComment({ path: "src/App.tsx", side: "RIGHT", line: 3 });
    store.setCommentBody("Unsaved editor text");

    current = refreshed;
    await store.refreshActive();
    expect(store.active()).toMatchObject({
      session: refreshed, comments: [expect.objectContaining({ body: "Pending draft" })],
      commentBody: "Unsaved editor text", commentTarget: expect.objectContaining({ line: 3 }),
      refreshing: false,
    });
    expect(store.active()?.viewed.has("src/App.tsx")).toBe(true);
    await store.refreshActive();
    expect(refresh).toHaveBeenCalledTimes(2);
    expect(store.active()).toMatchObject({ session: { title: "Updated handoff" }, refreshing: false });
  });
});

describe("submitted comment mutations", () => {
  beforeEach(() => localStorage.clear());

  async function storeWithSubmitted(methods: Partial<ReviewProvider> = {}, author = "octocat", open = true) {
    const comment: ReviewComment = {
      id: "101", path: "src/App.tsx", side: "RIGHT", line: 12,
      body: "Original GitHub body", state: "submitted", author,
    };
    const submittedSession = { ...session, viewer: "octocat", comments: [comment] };
    const store = createReviewWorkspace({
      ...provider, ...methods,
      load: async () => submittedSession,
      refresh: async () => submittedSession,
    });
    if (open) await store.openGithub("cli/cli", 1);
    return { store, comment };
  }

  it("updates an own submitted comment and closes the editor only on success", async () => {
    const updateComment = vi.fn<NonNullable<ReviewProvider["updateComment"]>>().mockResolvedValue(undefined);
    const { store, comment } = await storeWithSubmitted({ updateComment });
    store.editComment(comment.id);
    store.setCommentBody("Updated on GitHub");
    await expect(store.saveComment()).resolves.toBe(true);
    expect(updateComment).toHaveBeenCalledWith(expect.objectContaining({ id: session.id }), comment.id, "Updated on GitHub");
    expect(store.active()!.session!.comments[0].body).toBe("Updated on GitHub");
    expect(store.active()!.commentTarget).toBeNull();
    expect(store.active()!.commentSaving).toBe(false);
  });

  it("keeps the original body and editor after an update failure", async () => {
    const { store, comment } = await storeWithSubmitted({ updateComment: async () => { throw new Error("GitHub update failed"); } });
    store.editComment(comment.id);
    store.setCommentBody("Unsaved update");
    await expect(store.saveComment()).resolves.toBe(false);
    expect(store.active()!.session!.comments[0].body).toBe("Original GitHub body");
    expect(store.active()!.commentBody).toBe("Unsaved update");
    expect(store.active()!.commentTarget).not.toBeNull();
    expect(store.active()!.commentError).toBe("GitHub update failed");
  });

  it("restores a submitted-comment edit only while its comment still exists", async () => {
    const { store, comment } = await storeWithSubmitted();
    store.editComment(comment.id);
    store.setCommentBody("Unsaved submitted edit");
    await vi.waitFor(() => expect(localStorage.getItem(REVIEW_DRAFTS_STORAGE_KEY)).toContain("Unsaved submitted edit"));

    const restored = await storeWithSubmitted({}, "octocat", false);
    restored.store.restore();
    await vi.waitFor(() => expect(restored.store.active()?.status).toBe("ready"));
    expect(restored.store.active()).toMatchObject({ commentBody: "Unsaved submitted edit", editingCommentId: comment.id });

    const drafts = JSON.parse(localStorage.getItem(REVIEW_DRAFTS_STORAGE_KEY)!);
    drafts[session.id].editingCommentId = "missing";
    localStorage.setItem(REVIEW_DRAFTS_STORAGE_KEY, JSON.stringify(drafts));
    const stale = await storeWithSubmitted({}, "octocat", false);
    stale.store.restore();
    await vi.waitFor(() => expect(stale.store.active()?.status).toBe("ready"));
    expect(stale.store.active()).toMatchObject({ commentTarget: null, commentBody: "", editingCommentId: undefined });
  });

  it("deletes only own comments and preserves the comment after a failure", async () => {
    const deleteComment = vi.fn<NonNullable<ReviewProvider["deleteComment"]>>().mockResolvedValue(undefined);
    const { store, comment } = await storeWithSubmitted({ deleteComment });
    await expect(store.deleteSubmittedComment(comment.id)).resolves.toBe(true);
    expect(deleteComment).toHaveBeenCalledWith(expect.objectContaining({ id: session.id }), comment.id);
    expect(store.active()!.session!.comments).toEqual([]);

    const failed = await storeWithSubmitted({ deleteComment: async () => { throw new Error("GitHub delete failed"); } });
    await expect(failed.store.deleteSubmittedComment(failed.comment.id)).resolves.toBe(false);
    expect(failed.store.active()!.session!.comments).toHaveLength(1);
    expect(failed.store.active()!.commentError).toBe("GitHub delete failed");

    const other = await storeWithSubmitted({ deleteComment }, "another-user");
    other.store.editComment(other.comment.id);
    expect(other.store.active()!.commentTarget).toBeNull();
    await expect(other.store.deleteSubmittedComment(other.comment.id)).resolves.toBe(false);
    expect(deleteComment).toHaveBeenCalledTimes(1);
  });
});

describe("thread replies", () => {
  beforeEach(() => localStorage.clear());

  function threadedSession(replyCount = 1): ReviewSession {
    const root = { id: "1", path: "src/App.tsx", side: "RIGHT" as const, line: 2, body: "Root", state: "submitted" as const, author: "reviewer" };
    const replies = Array.from({ length: replyCount }, (_, index) => ({ ...root, id: `${index + 2}`, parentId: "1", body: `Reply ${index + 1}` }));
    return {
      ...session, comments: [root, ...replies],
      threads: [{ id: "thread-1", parentId: "1", resolved: false, outdated: false, comments: [root, ...replies] }],
    };
  }

  it("groups replies and refreshes only after successful posting", async () => {
    const updated = threadedSession(2);
    const replyToThread = vi.fn<NonNullable<ReviewProvider["replyToThread"]>>().mockResolvedValue(updated.threads![0]);
    const store = createReviewWorkspace({ ...provider, load: async () => threadedSession(), replyToThread });
    await store.openGithub("cli/cli", 1);
    expect(store.commentTrees()[0].children).toHaveLength(1);
    store.startReply("thread-1");
    store.setReplyBody("Second reply");
    expect(await store.replyToThread()).toBe(true);
    expect(replyToThread).toHaveBeenCalledWith(expect.objectContaining({ id: session.id }), "thread-1", "Second reply");
    expect(store.active()?.replyingThreadId).toBeUndefined();
    expect(store.active()?.replyBody).toBe("");
    expect(store.commentTrees()[0].children).toHaveLength(2);
  });

  it("keeps the reply editor after a failure", async () => {
    const store = createReviewWorkspace({
      ...provider, load: async () => threadedSession(),
      replyToThread: async () => { throw new Error("Reply failed"); },
    });
    await store.openGithub("cli/cli", 1);
    store.startReply("thread-1");
    store.setReplyBody("Keep this reply");
    expect(await store.replyToThread()).toBe(false);
    expect(store.active()).toMatchObject({ replyingThreadId: "thread-1", replyBody: "Keep this reply", replyError: "Reply failed" });
  });
});

describe("review submission", () => {
  beforeEach(() => localStorage.clear());

  async function storeWithComment(submit: ReviewProvider["submit"]) {
    const store = createReviewWorkspace({ ...provider, submit });
    await store.openGithub("cli/cli", 1);
    store.startComment({ path: "src/App.tsx", side: "RIGHT", line: 12, startLine: 8, startSide: "RIGHT" });
    store.setCommentBody("Pending note");
    store.saveComment();
    return store;
  }

  it("submits pending comments and clears drafts only after confirmation", async () => {
    const submit = vi.fn<ReviewProvider["submit"]>().mockResolvedValue({ id: "review-1", url: "https://github.com/cli/cli/pull/1#pullrequestreview-1" });
    const store = await storeWithComment(submit);

    await expect(store.submitReview("Overall summary", "request-changes")).resolves.toBe(true);
    expect(submit).toHaveBeenCalledWith(session, expect.objectContaining({
      body: "Overall summary", event: "request-changes",
      comments: [expect.objectContaining({ body: "Pending note", line: 12, startLine: 8 })],
    }));
    expect(store.active()!.comments).toEqual([]);
    expect(store.active()!.submitting).toBe(false);
    expect(store.active()!.lastSubmissionUrl).toContain("pullrequestreview-1");
    expect(JSON.parse(localStorage.getItem(REVIEW_COMMENTS_STORAGE_KEY)!)[session.id]).toEqual([]);
  });

  it("keeps pending drafts and shows provider errors after a failed submission", async () => {
    const store = await storeWithComment(async () => { throw new Error("GitHub validation failed"); });

    await expect(store.submitReview("", "comment")).resolves.toBe(false);
    expect(store.active()!.comments).toHaveLength(1);
    expect(store.active()!.submissionError).toBe("GitHub validation failed");
    expect(store.active()!.submitting).toBe(false);
  });

  it("requires a summary when requesting changes", async () => {
    const submit = vi.fn<ReviewProvider["submit"]>();
    const store = await storeWithComment(submit);
    await expect(store.submitReview("  ", "request-changes")).resolves.toBe(false);
    expect(submit).not.toHaveBeenCalled();
    expect(store.active()!.comments).toHaveLength(1);
  });
});
