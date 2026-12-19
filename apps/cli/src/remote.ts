import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { spawn } from "node:child_process";
import { join } from "node:path";
import { sendReviewFile, sharedToken } from "./rex.js";

const MAX_ARTIFACT_BYTES = 20 * 1024 * 1024;
export type RemoteReviewOptions = { id: string; url: string; origin: string; tokenEnv: string; tokenFile?: string; remote?: { host: string; port: number; path: string } };
export type FeedbackOptions = { id: string; to: string };

export function parseFeedbackArgs(args: string[]): FeedbackOptions {
  let id = "";
  let to = "";
  for (let index = 0; index < args.length; index += 1) {
    const value = args[index];
    if (value === "--id") id = args[++index] ?? "";
    else if (value === "--to") to = args[++index] ?? "";
    else if (!value.startsWith("-") && !id) id = value;
    else throw new Error(`Unknown feedback option: ${value}`);
  }
  validateReviewId(id);
  if (!to) throw new Error("Feedback requires --to HOST");
  return { id, to };
}

export async function sendReviewFeedback(options: FeedbackOptions, env: NodeJS.ProcessEnv = process.env) {
  const home = env.HOME;
  if (!home) throw new Error("HOME is not set");
  const source = join(env.QUAK_REVIEW_DIR ?? join(home, ".quak", "reviews"), `${options.id}.feedback.json`);
  const artifact = JSON.parse(readFileSync(source, "utf8")) as { id?: unknown; reviewId?: unknown; event?: unknown; comments?: unknown };
  if (Buffer.byteLength(JSON.stringify(artifact)) > MAX_ARTIFACT_BYTES) throw new Error("Feedback exceeds the 20 MiB size limit");
  if (artifact.id !== `agent-feedback:${options.id}` || artifact.reviewId !== options.id || artifact.event !== "comment" || !Array.isArray(artifact.comments)) {
    throw new Error("The local feedback artifact is invalid or does not match the review ID");
  }
  return sendReviewFile(source, `${options.id}.feedback.json`, options.to, env, false);
}

export type RemoteReviewFetch = (options: RemoteReviewOptions, env?: NodeJS.ProcessEnv) => Promise<string>;

export function parseRemoteReviewArgs(args: string[]): RemoteReviewOptions {
  let id = "";
  let url = "";
  let origin = "quak";
  let tokenEnv = "QUAK_REVIEW_TOKEN";
  let tokenFile: string | undefined;
  let remote: RemoteReviewOptions["remote"];
  for (let index = 0; index < args.length; index += 1) {
    const value = args[index];
    if (value === "--from-url") url = args[++index] ?? "";
    else if (value === "--id") id = args[++index] ?? "";
    else if (value === "--origin" || value === "--client") origin = args[++index] ?? "";
    else if (value === "--token-env") tokenEnv = args[++index] ?? "";
    else if (value === "--token-file") tokenFile = args[++index];
    else if (value === "--remote") remote = { host: args[++index] ?? "", port: 50304, path: "/review.json" };
    else if (value === "--remote-port") {
      if (!remote) throw new Error("--remote-port requires --remote");
      remote.port = Number(args[++index]);
    } else if (value === "--path") {
      if (!remote) throw new Error("--path requires --remote");
      remote.path = args[++index] ?? "";
    }
    else if (!value.startsWith("-") && origin === "quak") origin = value;
    else throw new Error(`Unknown remote review option: ${value}`);
  }
  if (!id || (!url && !remote)) throw new Error("Usage: quak review agent --from-url <url> --id <review-id> [--client pi] [--token-env NAME | --token-file PATH]");
  validateReviewId(id);
  if (remote) {
    if (url) throw new Error("Use either --from-url or --remote, not both");
    if (!remote.host || !Number.isInteger(remote.port) || remote.port < 1 || remote.port > 65535 || !remote.path.startsWith("/")) throw new Error("Invalid Rex remote host, port, or path");
    return { id, url: "", origin, tokenEnv, tokenFile, remote };
  }
  const parsed = new URL(url);
  const local = ["127.0.0.1", "localhost", "::1"].includes(parsed.hostname);
  if (parsed.protocol !== "https:" && !(parsed.protocol === "http:" && local)) {
    throw new Error("Remote reviews require HTTPS, except for a local tunnel on 127.0.0.1 or localhost");
  }
  return { id, url, origin, tokenEnv, tokenFile };
}

export function validateReviewId(id: string) {
  if (!/^[A-Za-z0-9._-]{1,128}$/.test(id) || id === "." || id === "..") {
    throw new Error("Invalid review ID. Use 1–128 ASCII letters, numbers, dots, dashes, or underscores.");
  }
}

export function validateAgentArtifact(value: unknown, id: string) {
  if (!value || typeof value !== "object") throw new Error("Remote review must be a JSON object");
  const artifact = value as { id?: unknown; source?: { kind?: unknown; reviewId?: unknown }; files?: unknown; patches?: unknown };
  if (artifact.id !== `agent:${id}` || artifact.source?.kind !== "agent" || artifact.source.reviewId !== id) {
    throw new Error("Remote review ID or source does not match the requested handoff");
  }
  if (!Array.isArray(artifact.files) || artifact.files.some((file) => !file || typeof file !== "object" || typeof (file as { path?: unknown }).path !== "string")) {
    throw new Error("Remote review files must contain valid file paths");
  }
  if (artifact.patches !== undefined && (!artifact.patches || typeof artifact.patches !== "object" || Array.isArray(artifact.patches) || Object.values(artifact.patches).some((patch) => typeof patch !== "string"))) {
    throw new Error("Remote review patches must be a string map");
  }
}

async function responseBytes(response: Response) {
  const length = Number(response.headers.get("content-length") ?? 0);
  if (length > MAX_ARTIFACT_BYTES) throw new Error("Remote review exceeds the 20 MiB size limit");
  if (!response.body) return new Uint8Array();
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_ARTIFACT_BYTES) {
      await reader.cancel();
      throw new Error("Remote review exceeds the 20 MiB size limit");
    }
    chunks.push(value);
  }
  const result = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { result.set(chunk, offset); offset += chunk.byteLength; }
  return result;
}

export const fetchAgentReview: RemoteReviewFetch = async (options, env = process.env) => {
  if (options.remote) {
    const forward = await startRexForward(options.remote, env);
    try {
      return await downloadAgentReview(options, new URL(options.remote.path, forward.url).toString(), env);
    } finally {
      await forward.close();
    }
  }
  return downloadAgentReview(options, options.url, env);
};

async function startRexForward(remote: NonNullable<RemoteReviewOptions["remote"]>, env: NodeJS.ProcessEnv) {
  const child = spawn(env.QUAK_REX_BIN ?? "rex", ["-S", remote.host, "forward", "open", "--url-only", `127.0.0.1:${remote.port}`], { stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, ...env } });
  let output = "";
  let stderr = "";
  let settled = false;
  const childExit = new Promise<void>((resolve) => child.once("exit", () => resolve()));
  const url = await new Promise<string>((resolve, reject) => {
    const timeout = setTimeout(() => finish(new Error("Timed out waiting for the Rex port forward")), 15_000);
    const finish = (error?: Error, value?: string) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      if (error) { child.kill("SIGTERM"); reject(error); } else resolve(value!);
    };
    child.stdout.on("data", (chunk: Buffer) => {
      output += chunk.toString();
      const match = output.match(/https?:\/\/[^\s]+/);
      if (match) finish(undefined, match[0]);
    });
    child.stderr.on("data", (chunk: Buffer) => { stderr += chunk.toString(); });
    child.once("error", (error) => finish(error));
    child.once("exit", (code) => { if (!settled) finish(new Error(`Rex port forward exited (${code ?? "unknown"})${stderr ? `: ${stderr.trim()}` : ""}`)); });
  });
  return {
    url,
    close: async () => {
      if (child.exitCode !== null || child.signalCode !== null) return;
      child.kill("SIGTERM");
      await Promise.race([childExit, new Promise<void>((resolve) => setTimeout(resolve, 2_000))]);
      if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
    },
  };
}

async function downloadAgentReview(options: RemoteReviewOptions, url: string, env: NodeJS.ProcessEnv) {
  const explicitToken = options.tokenFile ? readFileSync(options.tokenFile, "utf8").trim() : env[options.tokenEnv]?.trim();
  if (options.tokenFile && !explicitToken) throw new Error("The remote review token file is empty");
  const token = explicitToken || await sharedToken(options.id, env, options.remote?.host);
  const response = await fetch(url, {
    headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    redirect: "error",
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) throw new Error(`Remote review download failed: HTTP ${response.status}`);
  const bytes = await responseBytes(response);
  let artifact: unknown;
  try { artifact = JSON.parse(new TextDecoder().decode(bytes)); } catch { throw new Error("Remote review is not valid JSON"); }
  validateAgentArtifact(artifact, options.id);
  const home = env.HOME;
  if (!home) throw new Error("HOME is not set");
  const directory = env.QUAK_REVIEW_DIR ?? join(home, ".quak", "reviews");
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const target = join(directory, `${options.id}.json`);
  const temporary = join(directory, `.${options.id}.${process.pid}.${crypto.randomUUID()}.tmp`);
  try {
    writeFileSync(temporary, bytes, { flag: "wx", mode: 0o600 });
    renameSync(temporary, target);
  } catch (error) {
    rmSync(temporary, { force: true });
    throw error;
  }
  return target;
};
