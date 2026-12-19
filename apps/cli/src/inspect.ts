import { readFileSync } from "node:fs";
import { join } from "node:path";
import { validateAgentArtifact, validateReviewId } from "./remote.js";

export type InspectOptions = { id: string; file?: string };
export function parseInspectArgs(args: string[], needsFile = false): InspectOptions {
  let id = "";
  let file: string | undefined;
  for (let index = 0; index < args.length; index += 1) {
    const value = args[index];
    if (value === "--id") id = args[++index] ?? "";
    else if (value === "--file") file = args[++index] ?? "";
    else if (!value.startsWith("-") && !id) id = value;
    else throw new Error(`Unknown review inspection option: ${value}`);
  }
  validateReviewId(id);
  if (needsFile && !file) throw new Error("review diff requires --file PATH; use review files to choose one file");
  return { id, file };
}

export function readLocalReview(id: string, env: NodeJS.ProcessEnv = process.env) {
  if (!env.HOME) throw new Error("HOME is not set");
  const path = join(env.QUAK_REVIEW_DIR ?? join(env.HOME, ".quak", "reviews"), `${id}.json`);
  const artifact = JSON.parse(readFileSync(path, "utf8")) as {
    id: string;
    files: Array<{ path: string; status?: string; additions?: number; deletions?: number; patch?: string }>;
    patches?: Record<string, string>;
  };
  validateAgentArtifact(artifact, id);
  return artifact;
}

export function reviewSummary(artifact: ReturnType<typeof readLocalReview>) {
  const additions = artifact.files.reduce((total, file) => total + (file.additions ?? 0), 0);
  const deletions = artifact.files.reduce((total, file) => total + (file.deletions ?? 0), 0);
  return `${artifact.id}: ${artifact.files.length} files, +${additions} -${deletions}. Use quak review files --id ${artifact.id.replace(/^agent:/, "")} and quak review diff --id ${artifact.id.replace(/^agent:/, "")} --file PATH.`;
}

export function reviewFiles(artifact: ReturnType<typeof readLocalReview>) {
  return artifact.files.map((file) => `${file.path} +${file.additions ?? 0} -${file.deletions ?? 0}${file.status ? ` ${file.status}` : ""}`).join("\n");
}

export function reviewDiff(artifact: ReturnType<typeof readLocalReview>, path: string) {
  const patch = artifact.patches?.[path] ?? artifact.files.find((file) => file.path === path)?.patch;
  if (!patch) throw new Error(`No patch found for ${path}`);
  return patch;
}
