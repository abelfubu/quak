import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { validateAgentArtifact, validateReviewId } from "./remote.js";

export type CreateReviewOptions = {
  base: string;
  head: string;
  id: string;
  title?: string;
  origin: string;
  open: boolean;
  force: boolean;
  cwd?: string;
};

type GitFile = { path: string; oldPath?: string; status: "added" | "modified" | "deleted" | "renamed"; additions: number; deletions: number; binary?: boolean };

export function parseCreateReviewArgs(args: string[]): CreateReviewOptions {
  let base = "";
  let head = "HEAD";
  let id = "";
  let title: string | undefined;
  let origin = "quak-git";
  let open = false;
  let force = false;
  for (let index = 0; index < args.length; index += 1) {
    const value = args[index];
    if (value === "--base") base = args[++index] ?? "";
    else if (value === "--head") head = args[++index] ?? "";
    else if (value === "--id") id = args[++index] ?? "";
    else if (value === "--title") title = args[++index];
    else if (value === "--origin" || value === "--client") origin = args[++index] ?? "";
    else if (value === "--open") open = true;
    else if (value === "--force") force = true;
    else if (!value.startsWith("-") && !base) base = value;
    else if (!value.startsWith("-") && !id) id = value;
    else throw new Error(`Unknown create review option: ${value}`);
  }
  if (!base || !head || !id) throw new Error("Usage: quak review create --base REV --id ID [--head REV] [--title TEXT] [--open] [--force]");
  validateReviewId(id);
  return { base, head, id, title, origin, open, force };
}

function git(args: string[], cwd?: string): string {
  return execFileSync("git", args, { cwd, encoding: "utf8", maxBuffer: 64 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"] }).trimEnd();
}

function changedFiles(base: string, head: string, cwd?: string): GitFile[] {
  const tokens = git(["diff", "--name-status", "-z", base, head, "--"], cwd).split("\0");
  const files: GitFile[] = [];
  for (let index = 0; index < tokens.length; index += 1) {
    const statusToken = tokens[index];
    if (!statusToken) continue;
    const kind = statusToken[0];
    if (kind === "R" || kind === "C") {
      const oldPath = tokens[++index];
      const path = tokens[++index];
      if (!oldPath || !path) throw new Error("Git returned an incomplete rename");
      files.push({ path, oldPath, status: kind === "R" ? "renamed" : "modified", additions: 0, deletions: 0 });
    } else {
      const path = tokens[++index];
      if (!path) throw new Error("Git returned an incomplete file status");
      files.push({ path, status: kind === "A" ? "added" : kind === "D" ? "deleted" : "modified", additions: 0, deletions: 0 });
    }
  }
  const stats = git(["diff", "--numstat", "-z", base, head, "--"], cwd).split("\0");
  for (let index = 0; index < stats.length; index += 1) {
    const record = stats[index];
    if (!record) continue;
    const firstTab = record.indexOf("\t");
    const secondTab = record.indexOf("\t", firstTab + 1);
    if (firstTab < 0 || secondTab < 0) throw new Error("Git returned invalid numstat output");
    let path = record.slice(secondTab + 1);
    if (!path) {
      index += 1;
      path = stats[++index];
    }
    const file = files.find((candidate) => candidate.path === path);
    if (!file) continue;
    file.binary = record.slice(0, firstTab) === "-" || record.slice(firstTab + 1, secondTab) === "-";
    file.additions = file.binary ? 0 : Number(record.slice(0, firstTab));
    file.deletions = file.binary ? 0 : Number(record.slice(firstTab + 1, secondTab));
  }
  return files;
}

export function createGitReview(options: CreateReviewOptions, env: NodeJS.ProcessEnv = process.env): { path: string; files: number } {
  const files = changedFiles(options.base, options.head, options.cwd);
  const patches: Record<string, string> = {};
  for (const file of files) {
    const paths = file.oldPath ? [file.oldPath, file.path] : [file.path];
    const patch = git(["diff", "--no-ext-diff", "--unified=3", "--no-color", options.base, options.head, "--", ...paths], options.cwd);
    if (patch) patches[file.path] = `${patch}\n`;
  }
  const baseSha = git(["rev-parse", options.base], options.cwd);
  const headSha = git(["rev-parse", options.head], options.cwd);
  const artifact = {
    id: `agent:${options.id}`,
    title: options.title ?? `Review ${options.base}..${options.head}`,
    source: { kind: "agent", reviewId: options.id, origin: options.origin },
    base: { sha: baseSha, label: options.base },
    head: { sha: headSha, label: options.head },
    files,
    comments: [],
    capabilities: { approve: false, requestChanges: false, submitComments: true },
    patches,
  };
  validateAgentArtifact(artifact, options.id);
  const home = env.HOME;
  if (!home) throw new Error("HOME is not set");
  const directory = env.QUAK_REVIEW_DIR ?? join(home, ".quak", "reviews");
  const target = join(directory, `${options.id}.json`);
  if (existsSync(target) && !options.force) throw new Error(`Review ${options.id} already exists. Use --force to replace it or choose another ID.`);
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const temporary = join(directory, `.${options.id}.${process.pid}.tmp`);
  try {
    writeFileSync(temporary, `${JSON.stringify(artifact, null, 2)}\n`, { flag: "wx", mode: 0o600 });
    renameSync(temporary, target);
  } catch (error) {
    rmSync(temporary, { force: true });
    throw error;
  }
  return { path: target, files: files.length };
}
