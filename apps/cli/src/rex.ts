import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { promisify } from "node:util";

const exec = promisify(execFile);
export type TokenStore = (env?: NodeJS.ProcessEnv) => string;

export function tokenPath(env: NodeJS.ProcessEnv = process.env) {
  if (!env.HOME) throw new Error("HOME is not set");
  return join(env.HOME, ".local", "share", "quak", "tokens.json");
}

export const fileTokenStore: TokenStore = (env = process.env) => {
  try { chmodSync(dirname(tokenPath(env)), 0o700); } catch { /* created on demand */ }
  try { chmodSync(tokenPath(env), 0o600); } catch { /* new store */ }
  return tokenPath(env);
};

export function saveToken(id: string, token: string, env: NodeJS.ProcessEnv = process.env, store = fileTokenStore) {
  const path = store(env);
  let values: Record<string, string> = {};
  try { values = JSON.parse(readFileSync(path, "utf8")); } catch { /* new store */ }
  values[id] = token;
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  writeFileSync(path, JSON.stringify(values), { mode: 0o600 });
  chmodSync(path, 0o600);
}

export function loadToken(id: string, env: NodeJS.ProcessEnv = process.env, store = fileTokenStore) {
  try {
    const values = JSON.parse(readFileSync(store(env), "utf8")) as Record<string, string>;
    return values[id];
  } catch { return undefined; }
}

export async function sharedToken(id: string, env: NodeJS.ProcessEnv = process.env) {
  try {
    const result = await exec(env.QUAK_REX_BIN ?? "rex", ["secret", "get", `quak/review/${id}`], { timeout: 5_000, env: { ...process.env, ...env } });
    return result.stdout.trim() || undefined;
  } catch { return undefined; }
}

export async function publishToken(id: string, token: string, env: NodeJS.ProcessEnv = process.env) {
  await exec(env.QUAK_REX_BIN ?? "rex", ["secret", "set", `quak/review/${id}`, token], { timeout: 10_000, env: { ...process.env, ...env } });
}

export async function rexPassword(env: NodeJS.ProcessEnv = process.env) {
  if (env.QUAK_REX_PASSWORD) return env.QUAK_REX_PASSWORD;
  const existing = loadToken("rex-handoff", env);
  if (existing) return existing;
  const shared = await sharedToken("handoff", env);
  if (shared) {
    saveToken("rex-handoff", shared, env);
    return shared;
  }
  const generated = randomUUID() + randomUUID();
  await publishToken("handoff", generated, env);
  saveToken("rex-handoff", generated, env);
  return generated;
}

export async function sendReviewFile(source: string, destination: string, client: string, env: NodeJS.ProcessEnv = process.env, openReview = true) {
  const command = env.QUAK_REX_BIN ?? "rex";
  const server = env.REX_SERVER ?? env.QUAK_REX_SERVER;
  const base = server ? ["-S", server] : [];
  const password = await rexPassword(env);
  await exec(command, [...base, "ssh", client, "mkdir -p \"$HOME/.quak/reviews\""], { timeout: 15_000, env: { ...process.env, ...env } });
  await exec(command, [...base, "cp", "--key", password, source, `${client}:~/.quak/reviews/${destination}`], { timeout: 60_000, env: { ...process.env, ...env } });
  if (openReview) {
    const id = destination.replace(/\.json$/, "");
    await exec(command, [...base, "ssh", client, "quak", "review", "agent", id, "quak"], { timeout: 15_000, env: { ...process.env, ...env } });
  }
  return `${client}:~/.quak/reviews/${destination}`;
}
