import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { parseSkillArgs, runSkill, skillSource } from "./skills.js";

const roots: string[] = [];
function home() {
  const root = mkdtempSync(join(tmpdir(), "quak-skill-test-"));
  roots.push(root);
  return root;
}
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }); });

describe("skill integration", () => {
  it("parses review shorthand and install options", () => {
    expect(parseSkillArgs(["--harness", "pi"], "quakreview")).toMatchObject({ name: "quakreview", harnesses: ["pi"] });
    expect(parseSkillArgs(["install", "quakgh", "--all", "--print"])).toMatchObject({ name: "quakgh", all: true, print: true });
  });

  it("installs a canonical skill and managed Pi symlink", () => {
    const root = home();
    const result = runSkill(parseSkillArgs(["quakreview", "--harness", "pi"]), { HOME: root });
    const target = join(root, ".pi/agent/skills/quakreview");
    expect(result).toContain("Installed quakreview");
    expect(readFileSync(join(target, "SKILL.md"), "utf8")).toBe(skillSource("quakreview"));
    expect(runSkill({ ...parseSkillArgs(["quakreview", "--harness", "pi"]), print: true }, { HOME: root })).toContain("name: quakreview");
  });

  it("does not overwrite an unmanaged skill", () => {
    const root = home();
    const target = join(root, ".pi/agent/skills/quakreview");
    mkdirSync(join(root, ".pi/agent/skills"), { recursive: true });
    writeFileSync(target, "keep me");
    expect(() => runSkill(parseSkillArgs(["quakreview", "--harness", "pi"]), { HOME: root })).toThrow("Refusing to overwrite unmanaged skill");
    expect(readFileSync(target, "utf8")).toBe("keep me");
  });
});
