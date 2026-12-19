import { beforeEach, describe, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { buildReviewFileTree, type ReviewSession, type ReviewSource, type ReviewSubmission } from "@quak/review-core";
import { GithubReviewProvider } from "./GithubReviewProvider";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));

const source: ReviewSource = { kind: "github", repo: "cli/cli", pullRequest: 1 };

describe("GithubReviewProvider", () => {
  beforeEach(() => { vi.mocked(invoke).mockReset(); });

  it("normalizes nullable Rust optional fields for file-tree and diff consumers", async () => {
    vi.mocked(invoke).mockImplementation(async (command) => {
      if (command === "load_github_patch_page") {
        return { files: [{ path: "README.md", status: "modified", oldPath: null, additions: 1, deletions: 0, patch: null }], nextCursor: null, hasNextPage: false };
      }
      return {
        repo: "cli/cli", number: 1, title: "Interactive PR list", body: "", author: "octocat", viewer: "octocat",
        headRef: "feature", headSha: "abc123", baseRef: "main", url: "https://github.com/cli/cli/pull/1",
        files: [{ path: "README.md", status: "modified", oldPath: null, additions: 1, deletions: 0 }],
      };
    });
    const provider = new GithubReviewProvider();
    const session = await provider.load(source);

    expect(session.files[0]).toMatchObject({ oldPath: undefined, binary: false });
    expect(() => buildReviewFileTree(session.files)).not.toThrow();
    expect((await provider.loadFileDiff(session, session.files[0])).file.binary).toBe(true);
  });

  it("invalidates cached patches when the same PR is loaded again", async () => {
    let head = "old";
    vi.mocked(invoke).mockImplementation(async (command) => {
      if (command === "load_github_review") {
        return {
          repo: "cli/cli", number: 1, title: "Updated PR", body: "", author: "octocat", viewer: "octocat",
          headRef: "feature", headSha: head, baseRef: "main", url: "",
          files: [{ path: "src/App.tsx", status: "modified", additions: 1, deletions: 1 }],
        };
      }
      return {
        files: [{ path: "src/App.tsx", status: "modified", additions: 1, deletions: 1, patch: `@@ -1 +1 @@\n-old\n+${head}` }],
        nextCursor: null, hasNextPage: false,
      };
    });
    const provider = new GithubReviewProvider();
    const oldSession = await provider.load(source);
    expect((await provider.loadFileDiff(oldSession, oldSession.files[0])).patch).toContain("+old");

    head = "new";
    const newSession = await provider.load(source);
    expect(newSession.head.sha).toBe("new");
    expect((await provider.loadFileDiff(newSession, newSession.files[0])).patch).toContain("+new");
    expect(vi.mocked(invoke).mock.calls.filter(([command]) => command === "load_github_patch_page")).toHaveLength(2);
  });

  it("loads patch pages on demand and caches every scanned file", async () => {
    vi.mocked(invoke).mockImplementation(async (command, args) => {
      if (command === "load_github_review") {
        return {
          repo: "cli/cli", number: 1, title: "Large PR", body: "", author: "octocat", viewer: "octocat",
          headRef: "feature", headSha: "abc123", baseRef: "main", url: "",
          files: [
            { path: "first.ts", status: "modified", additions: 1, deletions: 0 },
            { path: "second.ts", status: "modified", additions: 1, deletions: 0 },
          ],
        };
      }
      const cursor = (args as { cursor?: string } | undefined)?.cursor;
      return cursor === "2"
        ? { files: [{ path: "second.ts", status: "modified", additions: 1, deletions: 0, patch: "@@ -1 +1 @@\n-a\n+b" }], nextCursor: null, hasNextPage: false }
        : { files: [{ path: "first.ts", status: "modified", additions: 1, deletions: 0, patch: "@@ -1 +1 @@\n-a\n+b" }], nextCursor: "2", hasNextPage: true };
    });
    const provider = new GithubReviewProvider();
    const session = await provider.load(source);
    expect((await provider.loadFileDiff(session, session.files[0])).patch).toContain("+b");
    await provider.loadFileDiff(session, session.files[0]);
    expect(vi.mocked(invoke).mock.calls.filter(([command]) => command === "load_github_patch_page")).toHaveLength(1);
    expect((await provider.loadFileDiff(session, session.files[1])).patch).toContain("+b");
    expect(vi.mocked(invoke).mock.calls.filter(([command]) => command === "load_github_patch_page")).toHaveLength(2);
    expect(vi.mocked(invoke).mock.calls.at(-1)?.[1]).toMatchObject({ cursor: "2" });
    await provider.loadFileDiff(session, session.files[0]);
    expect(vi.mocked(invoke).mock.calls.filter(([command]) => command === "load_github_patch_page")).toHaveLength(2);
  });

  it("shares one in-flight patch scan between concurrent file selections", async () => {
    let resolvePage!: (value: unknown) => void;
    vi.mocked(invoke).mockImplementation(async (command) => {
      if (command === "load_github_review") {
        return {
          repo: "cli/cli", number: 1, title: "Concurrent", body: "", author: "octocat", viewer: "octocat",
          headRef: "feature", headSha: "abc123", baseRef: "main", url: "", comments: [],
          files: [
            { path: "first.ts", status: "modified", additions: 1, deletions: 0 },
            { path: "second.ts", status: "modified", additions: 1, deletions: 0 },
          ],
        };
      }
      return new Promise((resolve) => { resolvePage = resolve; });
    });
    const provider = new GithubReviewProvider();
    const session = await provider.load(source);
    expect(session.files.every((file) => !file.binary)).toBe(true);
    const first = provider.loadFileDiff(session, session.files[0]);
    const second = provider.loadFileDiff(session, session.files[1]);
    await vi.waitFor(() => expect(vi.mocked(invoke).mock.calls.filter(([command]) => command === "load_github_patch_page")).toHaveLength(1));
    resolvePage({
      files: [
        { path: "first.ts", status: "modified", additions: 1, deletions: 0, patch: "first patch" },
        { path: "second.ts", status: "modified", additions: 1, deletions: 0, patch: "second patch" },
      ],
      nextCursor: null, hasNextPage: false,
    });
    expect((await first).patch).toBe("first patch");
    expect((await second).patch).toBe("second patch");
    expect(vi.mocked(invoke).mock.calls.filter(([command]) => command === "load_github_patch_page")).toHaveLength(1);
  });

  it("replies with the thread ID and normalizes the returned thread", async () => {
    vi.mocked(invoke).mockResolvedValue({ id: "thread-1", comments: [] });
    const provider = new GithubReviewProvider();
    const session: ReviewSession = {
      id: "github:cli/cli#1", title: "Fixture", source,
      base: { sha: "main", label: "main" }, head: { sha: "abc", label: "feature" },
      files: [], comments: [], capabilities: { approve: true, requestChanges: true, submitComments: true },
    };
    await provider.replyToThread!(session, "thread-1", "A reply");
    expect(invoke).toHaveBeenCalledWith("reply_github_thread", { repo: "cli/cli", number: 1, threadId: "thread-1", body: "A reply" });
  });

  it("requires the PR head commit for submission", async () => {
    vi.mocked(invoke).mockResolvedValue({
      repo: "cli/cli", number: 1, title: "Missing SHA", body: "", author: "octocat", viewer: "octocat",
      headRef: "feature", baseRef: "main", url: "", comments: [], files: [],
    });
    const provider = new GithubReviewProvider();
    const session = await provider.load(source);
    session.head.sha = "";
    await expect(provider.submit(session, { body: "Review", event: "comment", comments: [] })).rejects.toThrow("head commit SHA is missing");
  });

  it("submits only pending comments against the loaded head SHA", async () => {
    vi.mocked(invoke).mockResolvedValue({ id: "review-1", url: "https://github.com/cli/cli/pull/1#pullrequestreview-1" });
    const provider = new GithubReviewProvider();
    const session: ReviewSession = {
      id: "github:cli/cli#1", title: "Fixture", source,
      base: { sha: "main", label: "main" }, head: { sha: "abc123", label: "feature" },
      files: [], comments: [], capabilities: { approve: true, requestChanges: true, submitComments: true },
    };
    const submission: ReviewSubmission = {
      body: "Summary", event: "comment",
      comments: [
        { id: "one", path: "README.md", body: "Pending", side: "RIGHT", line: 8, startLine: 4, startSide: "RIGHT", state: "pending" },
        { id: "two", path: "README.md", body: "Already sent", side: "LEFT", line: 2, state: "submitted" },
      ],
    };
    await provider.submit(session, submission);
    expect(invoke).toHaveBeenLastCalledWith("submit_github_review", {
      repo: "cli/cli", number: 1,
      submission: {
        body: "Summary", event: "comment", commitId: "abc123",
        comments: [{ path: "README.md", body: "Pending", side: "RIGHT", line: 8, startLine: 4, startSide: "RIGHT" }],
      },
    });
  });
});
