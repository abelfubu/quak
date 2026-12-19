import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { formatFeedback, parseFeedbackWaitArgs, readFeedback, waitForFeedback } from "./feedback.js";

const roots: string[] = [];
function setup() {
  const root = mkdtempSync(join(tmpdir(), "quak-feedback-"));
  roots.push(root);
  mkdirSync(join(root, "reviews"), { recursive: true });
  return { root, env: { HOME: root, QUAK_REVIEW_DIR: join(root, "reviews") } };
}
function writeFeedback(env: NodeJS.ProcessEnv, id = "demo") {
  writeFileSync(join(env.QUAK_REVIEW_DIR!, `${id}.feedback.json`), JSON.stringify({
    id: `agent-feedback:${id}`, reviewId: id, event: "comment", body: "Please fix this.",
    comments: [{ path: "src/a.ts", line: 4, side: "RIGHT", body: "Handle null." }],
  }));
}
afterEach(() => { while (roots.length) rmSync(roots.pop()!, { recursive: true, force: true }); });

describe("feedback wait", () => {
  it("parses JSON, timeout, and positional IDs", () => {
    expect(parseFeedbackWaitArgs(["demo", "--json", "--timeout", "50ms"])).toEqual({ id: "demo", json: true, timeoutMs: 50 });
    expect(() => parseFeedbackWaitArgs(["../bad"])).toThrow("Invalid review ID");
    expect(() => parseFeedbackWaitArgs(["demo", "--timeout", "soon"])).toThrow("Timeout");
  });

  it("returns existing feedback and formats only structured comments", () => {
    const { env } = setup();
    writeFeedback(env);
    const artifact = readFeedback("demo", env)!;
    expect(artifact.comments[0].path).toBe("src/a.ts");
    expect(formatFeedback(artifact, true)).not.toContain("\n");
    expect(formatFeedback(artifact, false)).toContain("src/a.ts:4 [RIGHT] Handle null.");
  });

  it("waits for a later atomic feedback file", async () => {
    const { env } = setup();
    const pending = waitForFeedback({ id: "demo", timeoutMs: 1000, json: true }, env);
    setTimeout(() => writeFeedback(env), 20);
    expect((await pending).reviewId).toBe("demo");
  });

  it("times out without inventing feedback", async () => {
    const { env } = setup();
    await expect(waitForFeedback({ id: "demo", timeoutMs: 20, json: true }, env)).rejects.toThrow("Timed out");
  });

  it("rejects malformed or mismatched feedback", () => {
    const { env } = setup();
    writeFileSync(join(env.QUAK_REVIEW_DIR!, "demo.feedback.json"), JSON.stringify({ id: "other", comments: [] }));
    expect(() => readFeedback("demo", env)).toThrow("does not match");
  });
});
