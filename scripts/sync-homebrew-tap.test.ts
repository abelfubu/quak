import { execFileSync } from "node:child_process";
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { APPS, CASKS, TAP_REPOSITORY, parseArgs, renderCask, syncExistingCasks } from "./sync-homebrew-tap.ts";

test("casks have pinned versions, arm64, and explicit auto-update policy", () => {
  for (const app of APPS) {
    const cask = readFileSync(join(CASKS, `${app.cask}.rb`), "utf8");
    assert.match(cask, /version "0\.1\.0-beta\.1"/);
    assert.match(cask, /sha256 "[a-f0-9]{64}"/);
    assert.match(cask, /auto_updates true/);
    assert.match(cask, /depends_on arch: :arm64/);
    assert.match(cask, /depends_on macos: :monterey/);
    assert.match(cask, /abelfubu\/quak\/releases\/download/);
  }
});
test("sync rejects invalid versions and hashes", () => {
  const directory = mkdtempSync(join(tmpdir(), "quak-release-"));
  writeFileSync(join(directory, "quak-review_0.1.0-beta.1_aarch64.dmg"), "not-a-dmg");
  assert.throws(() => syncExistingCasks(directory), /Release assets|SHA-256|ENOENT/);
});
test("render uses the canonical release repository and quoted cask fields", () => {
  const cask = renderCask(APPS[2], "0.1.0-beta.1", "a".repeat(64));
  assert.match(cask, /quak-review_#\{version\}_aarch64\.dmg/);
  assert.match(cask, /quak review\.app/);
  assert.doesNotMatch(cask, /zap trash/);
});
assert.equal(TAP_REPOSITORY, "abelfubu/homebrew-tap");
test("release arguments require a beta version and explicit publish", () => {
  assert.deepEqual(parseArgs(["--version", "0.1.0-beta.1", "--publish"]), { version: "0.1.0-beta.1", publish: true });
  assert.throws(() => parseArgs(["--unknown"]), /Unknown argument/);
});
test("actual Homebrew cask syntax passes Ruby parsing", () => {
  for (const app of APPS) {
    const output = execFileSync("ruby", ["-e", `require 'ripper'; abort unless Ripper.sexp(File.read(ARGV[0]))`, join(CASKS, `${app.cask}.rb`)], { encoding: "utf8" });
    assert.equal(output, "");
  }
});
