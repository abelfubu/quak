import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "vitest";
import { createGitReview, parseCreateReviewArgs } from "./git-review.js";

function repository() {
  const cwd = mkdtempSync(join(tmpdir(), "quak-git-review-"));
  execFileSync("git", ["init", "-q", cwd]);
  execFileSync("git", ["-C", cwd, "config", "user.email", "test@example.com"]);
  execFileSync("git", ["-C", cwd, "config", "user.name", "Quak Test"]);
  return cwd;
}

function commit(cwd: string, message: string) {
  execFileSync("git", ["-C", cwd, "add", "-A"]);
  execFileSync("git", ["-C", cwd, "commit", "-qm", message]);
  return execFileSync("git", ["-C", cwd, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
}

test("creates a validated agent artifact from a Git range", () => {
  const cwd = repository();
  writeFileSync(join(cwd, "README.md"), "before\n");
  const base = commit(cwd, "base");
  writeFileSync(join(cwd, "README.md"), "after\n");
  writeFileSync(join(cwd, "new file.ts"), "export const answer = 42;\n");
  const head = commit(cwd, "head");
  const reviewDir = join(cwd, "reviews");
  const result = createGitReview({ base, head, id: "demo", origin: "test", open: false, force: false, cwd }, { HOME: cwd, QUAK_REVIEW_DIR: reviewDir });
  assert.equal(result.files, 2);
  const artifact = JSON.parse(readFileSync(result.path, "utf8"));
  assert.equal(artifact.id, "agent:demo");
  assert.equal(artifact.base.sha, base);
  assert.equal(artifact.head.sha, head);
  assert.deepEqual(artifact.files.map((file: { path: string }) => file.path).sort(), ["README.md", "new file.ts"]);
  assert.match(artifact.patches["new file.ts"], /answer = 42/);
  assert.equal(artifact.capabilities.submitComments, true);
  assert.throws(() => createGitReview({ base, head, id: "demo", origin: "test", open: false, force: false, cwd }, { HOME: cwd, QUAK_REVIEW_DIR: reviewDir }), /already exists/);
});

test("supports renames and command-line range shorthand", () => {
  const cwd = repository();
  writeFileSync(join(cwd, "old.ts"), "export const value = 1;\n");
  const base = commit(cwd, "base");
  execFileSync("git", ["-C", cwd, "mv", "old.ts", "new.ts"]);
  const head = commit(cwd, "rename");
  const options = parseCreateReviewArgs([base, "rename-demo", "--head", head, "--force"]);
  assert.equal(options.base, base);
  assert.equal(options.id, "rename-demo");
  const result = createGitReview({ ...options, cwd }, { HOME: cwd, QUAK_REVIEW_DIR: join(cwd, "reviews") });
  const artifact = JSON.parse(readFileSync(result.path, "utf8"));
  assert.equal(artifact.files[0].status, "renamed");
  assert.equal(artifact.files[0].oldPath, "old.ts");
  assert.equal(artifact.files[0].path, "new.ts");
});
