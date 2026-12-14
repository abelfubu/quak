import { beforeEach, describe, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import type { ReviewComment, ReviewSource } from "@quak/review-core";
import { AgentReviewProvider } from "./AgentReviewProvider";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));

const source: ReviewSource = { kind: "agent", reviewId: "demo", origin: "quak" };
const artifact = {
  id: "agent:demo", title: "Agent handoff", source,
  base: { sha: "main", label: "main" }, head: { sha: "head", label: "agent" },
  files: [{ path: "src/App.tsx", status: "modified", additions: 1, deletions: 0 }],
  comments: [], capabilities: { approve: true, requestChanges: true, submitComments: true },
  patches: { "src/App.tsx": "@@ -1 +1 @@\n-old\n+new" },
};

describe("AgentReviewProvider", () => {
  beforeEach(() => vi.mocked(invoke).mockReset());

  it("loads a matching handoff and its patches with comment-only capabilities", async () => {
    vi.mocked(invoke).mockResolvedValue(artifact);
    const provider = new AgentReviewProvider();
    const session = await provider.load({ ...source, title: "Fix review flow" });
    expect(session.title).toBe("Fix review flow");
    expect(invoke).toHaveBeenCalledWith("load_agent_review", { reviewId: "demo" });
    expect(session.capabilities).toEqual({ approve: false, requestChanges: false, submitComments: true });
    expect((await provider.loadFileDiff(session, session.files[0])).patch).toContain("+new");
  });

  it("rejects an artifact for another review ID", async () => {
    vi.mocked(invoke).mockResolvedValue({ ...artifact, id: "agent:other" });
    await expect(new AgentReviewProvider().load(source)).rejects.toThrow("does not match");
  });

  it("writes only pending feedback through the agent handoff", async () => {
    vi.mocked(invoke).mockResolvedValueOnce(artifact).mockResolvedValueOnce({ id: "agent-feedback:demo", path: "/tmp/demo.feedback.json" });
    const provider = new AgentReviewProvider();
    const session = await provider.load(source);
    const comment: ReviewComment = { id: "local", path: "src/App.tsx", side: "RIGHT", line: 1, body: "Fix this", state: "pending" };
    await provider.submit(session, { body: "Summary", event: "comment", comments: [comment] });
    expect(invoke).toHaveBeenLastCalledWith("submit_agent_review", {
      reviewId: "demo",
      submission: { body: "Summary", event: "comment", commitId: "head", comments: [expect.objectContaining({ body: "Fix this" })] },
    });
    await expect(provider.submit(session, { body: "", event: "approve", comments: [] })).rejects.toThrow("only feedback comments");
  });
});
