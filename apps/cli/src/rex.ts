import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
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

function rexBase(env: NodeJS.ProcessEnv) {
  const server = env.REX_SERVER ?? env.QUAK_REX_SERVER;
  return server ? ["-S", server] : [];
}

function remoteTokenPath(id: string) {
  return `~/.quak/reviews/.${id}.token`;
}

export async function sharedToken(id: string, env: NodeJS.ProcessEnv = process.env, host?: string) {
  const local = loadToken(id, env);
  if (local || !host) return local;
  const directory = mkdtempSync(join(tmpdir(), "quak-token-"));
  const target = join(directory, "token");
  try {
    await exec(env.QUAK_REX_BIN ?? "rex", [...rexBase(env), "cp", `${host}:${remoteTokenPath(id)}`, target], { timeout: 15_000, env: { ...process.env, ...env } });
    const token = readFileSync(target, "utf8").trim();
    if (token) saveToken(id, token, env);
    return token || undefined;
  } catch { return undefined; }
  finally { rmSync(directory, { recursive: true, force: true }); }
}

export async function publishToken(id: string, token: string, env: NodeJS.ProcessEnv = process.env, host?: string) {
  saveToken(id, token, env);
  if (!host) return;
  const directory = mkdtempSync(join(tmpdir(), "quak-token-"));
  const source = join(directory, "token");
  try {
    writeFileSync(source, token, { mode: 0o600 });
    await exec(env.QUAK_REX_BIN ?? "rex", [...rexBase(env), "cp", source, `${host}:${remoteTokenPath(id)}`], { timeout: 30_000, env: { ...process.env, ...env } });
  } finally { rmSync(directory, { recursive: true, force: true }); }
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
  await exec(command, [...base, "cp", source, `${client}:~/.quak/reviews/${destination}`], { timeout: 60_000, env: { ...process.env, ...env } });
  if (openReview) {
    const id = destination.replace(/\.json$/, "");
    await exec(command, [...base, "-C", client, "open", `quak://review/open?source=agent&review=${encodeURIComponent(id)}&origin=quak`], { timeout: 15_000, env: { ...process.env, ...env } });
  }
  return `${client}:~/.quak/reviews/${destination}`;
}
