import assert from "node:assert/strict";
import { test } from "node:test";
import { NATIVE_APPS, parseNativeInstallArgs } from "./install-native.ts";

test("native installer defaults to all apps", () => {
  assert.deepEqual(parseNativeInstallArgs([]), { apps: ["db", "gh", "review"], launch: true });
});

test("native installer accepts one app and no-launch", () => {
  assert.deepEqual(parseNativeInstallArgs(["review", "--no-launch"]), { apps: ["review"], launch: false });
});

test("native installer rejects unknown apps and options", () => {
  assert.throws(() => parseNativeInstallArgs(["unknown"]), /db, gh, review, or all/);
  assert.throws(() => parseNativeInstallArgs(["--force"]), /Unknown option/);
  assert.throws(() => parseNativeInstallArgs(["db", "gh"]), /Choose one app/);
});

test("native process names are executable names, not display names", () => {
  assert.equal(NATIVE_APPS.db.binary, "quak-db");
  assert.equal(NATIVE_APPS.gh.binary, "quak-gh");
  assert.equal(NATIVE_APPS.review.binary, "quak-review");
  for (const app of Object.values(NATIVE_APPS)) assert.notEqual(app.binary, app.name);
});
