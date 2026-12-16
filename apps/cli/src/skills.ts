import { existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const SKILL_NAMES = ["quakdb", "quakgh", "quakreview"] as const;
export type SkillName = (typeof SKILL_NAMES)[number];
export type Harness = "pi" | "claude" | "codex";
export type SkillOptions = { name: SkillName; harnesses: Harness[]; all: boolean; skillsDir?: string; remove: boolean; print: boolean };

export const SKILL_HELP = `Install agent skills:
  quak skills install quakreview --harness pi
  quak skills install quakgh --all
  quak review skill --harness pi
  quak skills install quakdb --skills-dir /path/to/skills

Options: --harness pi|claude|codex (repeatable), --all, --remove, --print
Default harness: pi. Existing unmanaged files are never overwritten.`;

export function parseSkillArgs(args: string[], defaultName?: SkillName): SkillOptions {
  const values = [...args];
  if (values[0] === "install") values.shift();
  const candidate = values[0];
  const name = SKILL_NAMES.includes(candidate as SkillName) ? values.shift() as SkillName : defaultName;
  if (!name) throw new Error(SKILL_HELP);
  const options: SkillOptions = { name, harnesses: [], all: false, remove: false, print: false };
  for (let index = 0; index < values.length; index += 1) {
    const value = values[index];
    if (value === "--all") options.all = true;
    else if (value === "--remove") options.remove = true;
    else if (value === "--print") options.print = true;
    else if (value === "--skills-dir") {
      options.skillsDir = values[++index];
      if (!options.skillsDir) throw new Error("--skills-dir requires a path");
    } else if (value === "--harness") {
      const harness = values[++index] as Harness;
      if (!["pi", "claude", "codex"].includes(harness)) throw new Error("--harness must be pi, claude, or codex");
      options.harnesses.push(harness);
    } else throw new Error(`Unknown skill option: ${value}`);
  }
  return options;
}

export function skillSource(name: SkillName) {
  const candidates = [
    new URL(`./skills/${name}/SKILL.md`, import.meta.url),
    new URL(`../../../skills/${name}/SKILL.md`, import.meta.url),
  ];
  for (const candidate of candidates) {
    const path = fileURLToPath(candidate);
    if (existsSync(path)) return readFileSync(path, "utf8");
  }
  throw new Error(`The ${name} skill is missing. Reinstall the quak package.`);
}

const HARNESS_DIRS: Record<Harness, string> = {
  pi: ".pi/agent/skills",
  claude: ".claude/skills",
  codex: ".codex/skills",
};

function managedLink(path: string, canonical: string) {
  try { return lstatSync(path).isSymbolicLink() && realpathSync(path) === realpathSync(canonical); } catch { return false; }
}

export function runSkill(options: SkillOptions, env: NodeJS.ProcessEnv = process.env) {
  if (options.print) return skillSource(options.name);
  const home = env.HOME;
  if (!home) throw new Error("HOME is not set");
  const canonical = join(home, ".local", "share", "quak", "skills", options.name);
  const targets = [
    ...(options.all ? (Object.keys(HARNESS_DIRS) as Harness[]) : options.harnesses.length ? options.harnesses : ["pi" as Harness])
      .map((harness) => join(home, HARNESS_DIRS[harness], options.name)),
    ...(options.skillsDir ? [join(options.skillsDir, options.name)] : []),
  ];
  if (!options.remove) {
    mkdirSync(canonical, { recursive: true });
    const temporary = join(canonical, ".SKILL.md.tmp");
    writeFileSync(temporary, skillSource(options.name));
    renameSync(temporary, join(canonical, "SKILL.md"));
  }
  const results: string[] = [];
  for (const target of targets) {
    if (options.remove) {
      if (!existsSync(target) && !lstatSync(target, { throwIfNoEntry: false })) continue;
      if (!managedLink(target, canonical)) throw new Error(`Refusing to remove unmanaged skill: ${target}`);
      rmSync(target);
      results.push(`Removed ${target}`);
    } else {
      if (existsSync(target) || lstatSync(target, { throwIfNoEntry: false })) {
        if (!managedLink(target, canonical)) throw new Error(`Refusing to overwrite unmanaged skill: ${target}`);
      } else {
        mkdirSync(dirname(target), { recursive: true });
        symlinkSync(canonical, target, "dir");
      }
      results.push(`Installed ${options.name} → ${target}`);
    }
  }
  return results.join("\n");
}
