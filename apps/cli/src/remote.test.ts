import { createServer } from "node:http";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { fetchAgentReview, parseFeedbackArgs, parseRemoteReviewArgs, sendReviewFeedback, validateAgentArtifact } from "./remote.js";

const roots: string[] = [];
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }); });
function fixture(id = "remote-1") {
  return { id: `agent:${id}`, source: { kind: "agent", reviewId: id }, files: [{ path: "src/example.ts" }], patches: { "src/example.ts": "@@ -1 +1 @@" } };
}

describe("remote review handoff", () => {
  it("parses URL, ID, client, and token source", () => {
    expect(parseRemoteReviewArgs(["--from-url", "http://127.0.0.1:50304/review.json", "--id", "remote-1", "--client", "pi"])).toMatchObject({ id: "remote-1", origin: "pi", tokenEnv: "QUAK_REVIEW_TOKEN" });
    expect(() => parseRemoteReviewArgs(["--from-url", "http://example.com/review.json", "--id", "remote-1"])).toThrow("require HTTPS");
    expect(() => parseRemoteReviewArgs(["--from-url", "https://example.com/review.json", "--id", "../bad"])).toThrow("Invalid review ID");
    expect(parseRemoteReviewArgs(["--remote", "work", "--remote-port", "50304", "--id", "remote-1"])).toMatchObject({ id: "remote-1", remote: { host: "work", port: 50304, path: "/review.json" } });
  });

  it("downloads with a bearer token, validates, and atomically installs", async () => {
    const root = mkdtempSync(join(tmpdir(), "quak-remote-test-"));
    roots.push(root);
    let authorization = "";
    const server = createServer((request, response) => {
      authorization = request.headers.authorization ?? "";
      response.setHeader("content-type", "application/json");
      response.end(JSON.stringify(fixture()));
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Missing test server address");
    try {
      const path = await fetchAgentReview({ id: "remote-1", url: `http://127.0.0.1:${address.port}/review.json`, origin: "pi", tokenEnv: "QUAK_REVIEW_TOKEN" }, { HOME: root, QUAK_REVIEW_TOKEN: "secret" });
      expect(authorization).toBe("Bearer secret");
      expect(JSON.parse(readFileSync(path, "utf8"))).toEqual(fixture());
      expect(path).toBe(join(root, ".quak/reviews/remote-1.json"));
    } finally { await new Promise<void>((resolve) => server.close(() => resolve())); }
  });

  it("uses and cleans up an automatic Rex forward", async () => {
    const root = mkdtempSync(join(tmpdir(), "quak-rex-test-"));
    roots.push(root);
    const server = createServer((_request, response) => response.end(JSON.stringify(fixture())));
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Missing test server address");
    const rex = join(root, "rex");
    writeFileSync(rex, `#!/bin/sh\nif [ "$1" = "-S" ] && [ "$3" = "forward" ]; then printf 'http://127.0.0.1:${address.port}/review.json\\n'; exec sleep 30; fi\nif [ "$1" = "-S" ] && [ "$3" = "cp" ]; then exit 0; fi\nexit 0\n`, { mode: 0o755 });
    try {
      const path = await fetchAgentReview({ id: "remote-1", url: "", origin: "pi", tokenEnv: "QUAK_REVIEW_TOKEN", remote: { host: "work", port: 50304, path: "/review.json" } }, { HOME: root, QUAK_REX_BIN: rex });
      expect(readFileSync(path, "utf8")).toContain("remote-1");
    } finally { await new Promise<void>((resolve) => server.close(() => resolve())); }
  });

  it("transfers validated feedback through Rex without opening a review", async () => {
    const root = mkdtempSync(join(tmpdir(), "quak-feedback-test-"));
    roots.push(root);
    const directory = join(root, "reviews");
    const feedback = { id: "agent-feedback:remote-1", reviewId: "remote-1", event: "comment", comments: [{ path: "src/example.ts", line: 1, side: "RIGHT" }] };
    mkdirSync(directory, { recursive: true });
    writeFileSync(join(directory, "remote-1.feedback.json"), JSON.stringify(feedback));
    const rex = join(root, "rex");
    const log = join(root, "rex.log");
    writeFileSync(rex, `#!/bin/sh\nprintf '%s\\n' "$@" >> "$QUAK_TEST_REX_LOG"\n`, { mode: 0o755 });
    expect(parseFeedbackArgs(["--id", "remote-1", "--to", "work"])).toEqual({ id: "remote-1", to: "work" });
    const result = await sendReviewFeedback({ id: "remote-1", to: "work" }, { HOME: root, QUAK_REVIEW_DIR: directory, QUAK_REX_BIN: rex, QUAK_REX_PASSWORD: "secret", QUAK_TEST_REX_LOG: log });
    expect(result).toContain("remote-1.feedback.json");
    expect(readFileSync(log, "utf8")).toContain("remote-1.feedback.json");
    expect(readFileSync(log, "utf8")).not.toContain("quak://review");
  });

  it("rejects mismatched artifacts", () => {
    expect(() => validateAgentArtifact(fixture("other"), "remote-1")).toThrow("does not match");
  });
});
