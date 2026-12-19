import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

export type FeedbackArtifact = {
  id: string;
  reviewId: string;
  event: string;
  body: string;
  comments: Array<{ path?: string; line?: number; side?: string; body?: string }>;
};

export type FeedbackWaitOptions = { id: string; timeoutMs: number; json: boolean };

export function feedbackPath(id: string, env: NodeJS.ProcessEnv = process.env) {
  if (!env.HOME) throw new Error("HOME is not set");
  return join(env.QUAK_REVIEW_DIR ?? join(env.HOME, ".quak", "reviews"), `${id}.feedback.json`);
}

export function parseFeedbackWaitArgs(args: string[]): FeedbackWaitOptions {
  let id = "";
  let timeoutMs = 30 * 60_000;
  let json = false;
  for (let index = 0; index < args.length; index += 1) {
    const value = args[index];
    if (value === "--id") id = args[++index] ?? "";
    else if (value === "--timeout") timeoutMs = parseDuration(args[++index] ?? "");
    else if (value === "--json") json = true;
    else if (!value.startsWith("-") && !id) id = value;
    else throw new Error(`Unknown feedback wait option: ${value}`);
  }
  validateFeedbackId(id);
  return { id, timeoutMs, json };
}

function parseDuration(value: string) {
  const match = /^(\d+)(ms|s|m|h)?$/.exec(value);
  if (!match) throw new Error("Timeout must look like 30s, 30m, 1h, or 500ms");
  const amount = Number(match[1]);
  const multiplier = match[2] === "h" ? 3_600_000 : match[2] === "m" ? 60_000 : match[2] === "s" || !match[2] ? 1000 : 1;
  return amount * multiplier;
}

function validateFeedbackId(id: string) {
  if (!/^[A-Za-z0-9._-]{1,128}$/.test(id) || id === "." || id === "..") throw new Error("Invalid review ID");
}

export function validateFeedbackArtifact(value: unknown, id: string): FeedbackArtifact {
  if (!value || typeof value !== "object") throw new Error("Feedback must be a JSON object");
  const artifact = value as Partial<FeedbackArtifact>;
  if (artifact.id !== `agent-feedback:${id}` || artifact.reviewId !== id || artifact.event !== "comment" || !Array.isArray(artifact.comments)) {
    throw new Error("Feedback does not match the requested review ID");
  }
  if (artifact.comments.some((comment) => !comment || typeof comment !== "object" || typeof comment.path !== "string" || typeof comment.body !== "string" || typeof comment.line !== "number")) {
    throw new Error("Feedback contains an invalid comment");
  }
  return artifact as FeedbackArtifact;
}

export function readFeedback(id: string, env: NodeJS.ProcessEnv = process.env) {
  validateFeedbackId(id);
  const path = feedbackPath(id, env);
  if (!existsSync(path)) return undefined;
  const bytes = readFileSync(path);
  if (bytes.byteLength > 20 * 1024 * 1024) throw new Error("Feedback exceeds the 20 MiB size limit");
  let value: unknown;
  try { value = JSON.parse(bytes.toString("utf8")); } catch { throw new Error("Feedback is not valid JSON"); }
  return validateFeedbackArtifact(value, id);
}

export async function waitForFeedback(options: FeedbackWaitOptions, env: NodeJS.ProcessEnv = process.env) {
  const deadline = Date.now() + options.timeoutMs;
  while (true) {
    const artifact = readFeedback(options.id, env);
    if (artifact) return artifact;
    if (Date.now() >= deadline) throw new Error(`Timed out waiting for feedback for ${options.id}`);
    await new Promise((resolve) => setTimeout(resolve, Math.min(250, Math.max(1, deadline - Date.now()))));
  }
}

export function formatFeedback(artifact: FeedbackArtifact, json: boolean) {
  if (json) return JSON.stringify(artifact);
  const lines = [`Review ${artifact.reviewId}: ${artifact.event}`];
  if (artifact.body?.trim()) lines.push(artifact.body.trim());
  for (const comment of artifact.comments) lines.push(`${comment.path}:${comment.line} [${comment.side ?? "RIGHT"}] ${comment.body}`);
  return lines.join("\n");
}
