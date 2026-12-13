import { beforeEach, describe, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { buildReviewFileTree, type ReviewSession, type ReviewSource, type ReviewSubmission } from "@quak/review-core";
import { GithubReviewProvider } from "./GithubReviewProvider";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));

const source: ReviewSource = { kind: "github", repo: "cli/cli", pullRequest: 1 };

describe("GithubReviewProvider", () => {
  beforeEach(() => vi.mocked(invoke).mockReset());

  it("normalizes nullable Rust optional fields for file-tree and diff consumers", async () => {
    vi.mocked(invoke).mockResolvedValue({
      repo: "cli/cli", number: 1, title: "Interactive PR list", body: "", author: "octocat", viewer: "octocat",
      headRef: "feature", headSha: "abc123", baseRef: "main", url: "https://github.com/cli/cli/pull/1",
      files: [{ path: "README.md", status: "modified", oldPath: null, additions: 1, deletions: 0, patch: null }],
    });
    const provider = new GithubReviewProvider();
    const session = await provider.load(source);

    expect(session.files[0]).toMatchObject({ oldPath: undefined, binary: true });
    expect(() => buildReviewFileTree(session.files)).not.toThrow();
    expect((await provider.loadFileDiff(session, session.files[0])).patch).toBeUndefined();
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
