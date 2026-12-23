import { spawn, type ChildProcess, type SpawnOptions } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { rexArgs } from "./main.js";

/**
 * Loopback GH browser delivery for `quak gh` inside Rex.
 *
 * Starts the real `quak-gh-browser` server (built Rust binary serving the
 * SolidJS web root), waits for its single startup JSON line, and asks Rex to
 * open the returned URL on the client. The server process is detached on
 * success so this CLI can exit while it keeps serving; any startup or Rex
 * failure terminates the spawned server before the error is reported.
 *
 * The per-run token only travels in the server stdout line and the `rex open`
 * argv. It is never printed, logged, or placed in environment variables.
 */

export const GH_BROWSER_STARTUP_TIMEOUT_MS = 15_000;
export const GH_BROWSER_KILL_GRACE_MS = 2_000;

export interface GhBrowserStartup { url: string; token: string; port: number; }

/** Binary resolution: explicit override, then the development release build, then PATH. */
export function resolveGhBrowserBinary(env: NodeJS.ProcessEnv = process.env): string {
  if (env.QUAK_GH_BROWSER_BIN) return env.QUAK_GH_BROWSER_BIN;
  const development = fileURLToPath(new URL("../../gh/src-tauri/target/release/quak-gh-browser", import.meta.url));
  if (existsSync(development)) return development;
  return "quak-gh-browser";
}

/**
 * Web-root resolution: explicit override, then the built app next to this
 * package. An installed PATH binary has no predictable sibling web root, so
 * the error tells the user exactly how to provide one.
 */
export function resolveGhBrowserWebRoot(env: NodeJS.ProcessEnv = process.env): string {
  if (env.QUAK_GH_WEB_ROOT) return env.QUAK_GH_WEB_ROOT;
  const development = fileURLToPath(new URL("../../gh/dist", import.meta.url));
  if (existsSync(join(development, "index.html"))) return development;
  throw new Error("quak gh in Rex needs the built GH web root. Build it with `pnpm --filter @quak/gh build` or set QUAK_GH_WEB_ROOT to the apps/gh/dist directory.");
}

/** Validates the single startup JSON line. Error messages never contain the line or token. */
export function parseGhBrowserStartup(line: string): GhBrowserStartup {
  let payload: unknown;
  try { payload = JSON.parse(line); } catch {
    throw new Error("The quak gh browser server printed a malformed startup line.");
  }
  if (typeof payload !== "object" || payload === null) {
    throw new Error("The quak gh browser server printed a malformed startup line.");
  }
  const record = payload as Record<string, unknown>;
  if (typeof record.url !== "string" || !/^https?:\/\//.test(record.url)) {
    throw new Error("The quak gh browser server startup line has an invalid url.");
  }
  if (typeof record.token !== "string" || record.token.length < 16) {
    throw new Error("The quak gh browser server startup line has an invalid token.");
  }
  if (typeof record.port !== "number" || !Number.isInteger(record.port) || record.port < 1 || record.port > 65535) {
    throw new Error("The quak gh browser server startup line has an invalid port.");
  }
  return { url: record.url, token: record.token, port: record.port };
}

/**
 * Translates `quak://gh/open?repo=…&number=…` into repo/number query
 * parameters on the loopback browser URL, preserving its token parameter.
 */
export function translateGhDeepLink(deepLink: string, browserUrl: string): string {
  const link = new URL(deepLink);
  if (link.protocol !== "quak:" || link.hostname !== "gh" || link.pathname !== "/open") {
    throw new Error("Unsupported quak gh link; expected quak://gh/open.");
  }
  const repo = link.searchParams.get("repo");
  const number = Number(link.searchParams.get("number"));
  if (!repo || !/^[\w.-]+\/[\w.-]+$/.test(repo) || !Number.isSafeInteger(number) || number < 1) {
    throw new Error("Invalid quak gh pull-request link.");
  }
  const target = new URL(browserUrl);
  target.searchParams.set("repo", repo);
  target.searchParams.set("number", String(number));
  return target.toString();
}

export interface GhBrowserDeps {
  env?: NodeJS.ProcessEnv;
  timeoutMs?: number;
  spawn?: (command: string, args: string[], options: SpawnOptions) => ChildProcess;
  rexOpen?: (args: string[], env: NodeJS.ProcessEnv) => Promise<void>;
}

function defaultRexOpen(args: string[], env: NodeJS.ProcessEnv): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn("rex", args, { stdio: "ignore", env: { ...process.env, ...env } });
    child.once("error", (cause) => reject(new Error(`Could not run rex on this machine: ${cause.message}`)));
    child.once("close", (code) => code === 0
      ? resolve()
      : reject(new Error("Rex could not open the quak gh browser on the client.")));
  });
}

function readStartupLine(child: ChildProcess, timeoutMs: number): Promise<GhBrowserStartup> {
  return new Promise((resolve, reject) => {
    let buffer = "";
    let settled = false;
    const finish = (error: Error | null, startup?: GhBrowserStartup) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      child.stdout?.off("data", onData);
      child.off("exit", onExit);
      child.off("error", onSpawnError);
      if (error) reject(error);
      else resolve(startup!);
    };
    const timer = setTimeout(() => {
      finish(new Error(`The quak gh browser server did not start within ${timeoutMs}ms.`));
    }, timeoutMs);
    const onData = (chunk: Buffer | string) => {
      buffer += chunk.toString();
      const newline = buffer.indexOf("\n");
      if (newline === -1) return;
      try {
        finish(null, parseGhBrowserStartup(buffer.slice(0, newline)));
      } catch (cause) {
        finish(cause instanceof Error ? cause : new Error(String(cause)));
      }
    };
    const onExit = (code: number | null, signal: NodeJS.Signals | null) => {
      finish(new Error(`The quak gh browser server exited before starting (code ${code ?? signal ?? "unknown"}).`));
    };
    const onSpawnError = (cause: Error) => {
      finish(new Error(`Could not start the quak gh browser server: ${cause.message}`));
    };
    child.stdout?.on("data", onData);
    child.once("exit", onExit);
    child.once("error", onSpawnError);
  });
}

const terminating = new WeakSet<ChildProcess>();

async function terminate(child: ChildProcess | undefined): Promise<void> {
  if (!child || terminating.has(child)) return;
  terminating.add(child);
  if (child.exitCode !== null || child.signalCode !== null) return;
  child.stdout?.destroy();
  child.stderr?.destroy();
  await new Promise<void>((resolve) => {
    const finish = () => { clearTimeout(force); resolve(); };
    const force = setTimeout(() => {
      let signaled = false;
      try { signaled = child.kill("SIGKILL") !== false; } catch { finish(); return; }
      if (!signaled) finish();
    }, GH_BROWSER_KILL_GRACE_MS);
    child.once("exit", finish);
    let signaled = false;
    try { signaled = child.kill("SIGTERM") !== false; } catch { finish(); return; }
    if (!signaled) finish();
  });
}

/** Starts the loopback GH browser server and opens it on the Rex client. */
export async function launchGhBrowser(deepLink: string | undefined, deps: GhBrowserDeps = {}): Promise<void> {
  const env = deps.env ?? process.env;
  const binary = resolveGhBrowserBinary(env);
  const webRoot = resolveGhBrowserWebRoot(env);
  const timeoutMs = deps.timeoutMs ?? GH_BROWSER_STARTUP_TIMEOUT_MS;
  const spawnFn = deps.spawn ?? ((command, args, options) => spawn(command, args, options));
  const openInRex = deps.rexOpen ?? defaultRexOpen;
  let child: ChildProcess | undefined;
  try {
    // stderr must be "ignore" for the detached server: its Rust handler tasks use
    // eprintln!, and a piped or inherited stderr that we later destroy leaves the
    // server writing to a dead descriptor, panicking the Axum request task.
    // "/dev/null" from the start is valid for the process's entire lifetime.
    child = spawnFn(binary, ["--web-root", webRoot], { detached: true, stdio: ["ignore", "pipe", "ignore"], env: { ...process.env, ...env } });
    const startup = await readStartupLine(child, timeoutMs);
    const target = deepLink ? translateGhDeepLink(deepLink, startup.url) : startup.url;
    await openInRex(rexArgs("gh", target, env), env);
    child.stdout?.destroy();
    child.unref();
  } catch (cause) {
    await terminate(child);
    throw cause;
  }
}
