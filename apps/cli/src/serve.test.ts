import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { parseServeArgs, serveReview } from "./serve.js";
import { sharedToken } from "./rex.js";

const roots: string[] = [];
async function fetchWhenReady(url: string, init: RequestInit) {
  let lastError: unknown;
  for (let attempt = 0; attempt < 60; attempt += 1) {
    try { return await fetch(url, init); }
    catch (error) { lastError = error; await new Promise((resolve) => setTimeout(resolve, 50)); }
  }
  throw lastError;
}
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }); });

describe("review server", () => {
  it("parses host, port, ID, and origin", () => {
    expect(parseServeArgs(["--host", "work", "--id", "remote-1", "--port", "50304", "--origin", "pi"])).toEqual({ id: "remote-1", host: "work", port: 50304, origin: "pi", tokenEnv: "QUAK_REVIEW_TOKEN", tokenFile: undefined });
  });

  it("serves one authenticated artifact and then closes", async () => {
    const root = mkdtempSync(join(tmpdir(), "quak-serve-test-"));
    roots.push(root);
    const directory = join(root, "reviews");
    const artifact = { id: "agent:remote-1", source: { kind: "agent", reviewId: "remote-1" }, files: [{ path: "src/example.ts" }] };
    mkdirSync(directory, { recursive: true });
    writeFileSync(join(directory, "remote-1.json"), JSON.stringify(artifact));
    const serving = serveReview({ id: "remote-1", host: "work", port: 45678, origin: "pi", tokenEnv: "QUAK_REVIEW_TOKEN" }, { HOME: root, QUAK_REVIEW_DIR: directory, QUAK_REVIEW_TOKEN: "secret" });
    await new Promise((resolve) => setTimeout(resolve, 30));
    const response = await fetch("http://127.0.0.1:45678/review.json", { headers: { Authorization: "Bearer secret" } });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(artifact);
    await serving;
  });

  it("shares a generated token through Rex for unattended clients", async () => {
    const root = mkdtempSync(join(tmpdir(), "quak-shared-token-test-"));
    roots.push(root);
    const directory = join(root, "reviews");
    mkdirSync(directory, { recursive: true });
    writeFileSync(join(directory, "remote-2.json"), JSON.stringify({ id: "agent:remote-2", source: { kind: "agent", reviewId: "remote-2" }, files: [{ path: "README.md" }] }));
    const rex = join(root, "rex");
    writeFileSync(rex, `#!/bin/sh\nif [ "$1" = "cp" ]; then case "$2" in work:*) cat "$QUAK_TEST_TOKEN_FILE" > "$3" ;; *) cat "$2" > "$QUAK_TEST_TOKEN_FILE" ;; esac; fi\n`, { mode: 0o755 });
    const env = { HOME: root, QUAK_REVIEW_DIR: directory, QUAK_REX_BIN: rex, QUAK_TEST_TOKEN_FILE: join(root, "shared-token") };
    const serving = serveReview({ id: "remote-2", host: "work", port: 45679, origin: "pi", tokenEnv: "QUAK_REVIEW_TOKEN" }, env);
    await new Promise((resolve) => setTimeout(resolve, 150));
    const token = await sharedToken("remote-2", env);
    const response = await fetchWhenReady("http://127.0.0.1:45679/review.json", { headers: { Authorization: `Bearer ${token}` } });
    expect(response.status).toBe(200);
    await serving;
  });
});
