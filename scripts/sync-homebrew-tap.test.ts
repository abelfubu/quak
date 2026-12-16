import { execFileSync } from "node:child_process";
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { APPS, CASKS, FORMULAS, TAP_REPOSITORY, parseArgs, renderCask, renderFormula, syncExistingCasks } from "./sync-homebrew-tap.ts";

const RELEASE_VERSION = JSON.parse(readFileSync(new URL("../apps/cli/package.json", import.meta.url), "utf8")).version;

test("casks have pinned versions, arm64, and Homebrew-managed upgrades", () => {
  for (const app of APPS) {
    const cask = readFileSync(join(CASKS, `${app.cask}.rb`), "utf8");
    assert.ok(cask.includes(`version "${RELEASE_VERSION}"`));
    assert.match(cask, /sha256 "[a-f0-9]{64}"/);
    assert.doesNotMatch(cask, /auto_updates/);
    assert.match(cask, /depends_on arch: :arm64/);
    assert.match(cask, /depends_on macos: :monterey/);
    assert.doesNotMatch(cask, /license "MIT"/);
    assert.match(cask, new RegExp(`app "${app.bundle}"`));
    assert.match(cask, new RegExp(`name "${app.name}"`));
    assert.match(cask, /abelfubu\/quak\/releases\/download/);
    assert.match(cask, /postflight_steps do/);
  }
});
test("CLI formula pins the release asset and declares Node", () => {
  const formula = renderFormula("0.1.0-beta.1", "b".repeat(64));
  assert.match(formula, /url .*\/v0\.1\.0-beta\.1\/quak-cli-0\.1\.0-beta\.1\.tar\.gz"/);
  assert.match(formula, /license "MIT"/);
  assert.match(formula, /resource "quakdb"/);
  assert.match(formula, /bin.install "quakdb"/);
  assert.match(formula, /depends_on "node"/);
  assert.match(formula, /libexec.install Dir\["\*"\]/);
  assert.match(formula, /libexec}\/main\.js/);
  assert.match(formula, /assert_match version.to_s/);
  assert.match(readFileSync(join(FORMULAS, "quak.rb"), "utf8"), /class Quak < Formula/);
});
test("sync rejects invalid versions and hashes", () => {
  const directory = mkdtempSync(join(tmpdir(), "quak-release-"));
  writeFileSync(join(directory, "quak-review_0.1.0-beta.1_aarch64.dmg"), "not-a-dmg");
  assert.throws(() => syncExistingCasks(directory), /Release assets|SHA-256|ENOENT/);
});
test("render uses the canonical release repository and quoted fields", () => {
  const cask = renderCask(APPS[2], "0.1.0-beta.1", "a".repeat(64));
  assert.match(cask, /quak-review_#\{version\}_aarch64\.dmg/);
  assert.match(cask, /Quak Review\.app/);
  assert.doesNotMatch(cask, /zap trash/);
});
assert.equal(TAP_REPOSITORY, "abelfubu/homebrew-tap");
test("release arguments require a beta version and explicit publish", () => {
  assert.deepEqual(parseArgs(["--version", "0.1.0-beta.1", "--publish"]), { version: "0.1.0-beta.1", publish: true });
  assert.throws(() => parseArgs(["--unknown"]), /Unknown argument/);
});
test("actual Homebrew package syntax passes Ruby parsing", () => {
  for (const file of [...APPS.map((app) => join(CASKS, `${app.cask}.rb`)), join(FORMULAS, "quak.rb")]) {
    const output = execFileSync("ruby", ["-e", `require 'ripper'; abort unless Ripper.sexp(File.read(ARGV[0]))`, file], { encoding: "utf8" });
    assert.equal(output, "");
  }
});
