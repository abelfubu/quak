import { EventEmitter } from "node:events";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { describe, expect, it, vi } from "vitest";
import type { SpawnOptions } from "node:child_process";
import {
  GH_BROWSER_KILL_GRACE_MS,
  launchGhBrowser,
  parseGhBrowserStartup,
  resolveGhBrowserBinary,
  resolveGhBrowserWebRoot,
  translateGhDeepLink,
} from "./gh-browser.js";

const FAKE_TOKEN = "A".repeat(43);
const FAKE_LINE = JSON.stringify({ url: `http://127.0.0.1:49321/?token=${FAKE_TOKEN}`, token: FAKE_TOKEN, port: 49321 });

interface FakeServerOptions {
  line?: string;
  exitCode?: number | null;
  /** Delay in ms before the startup line is written. */
  lineDelay?: number;
  /** Emit child "error" without "exit", as a failed spawn (e.g. ENOENT) does. */
  spawnError?: Error;
  /** Make kill() return false and never emit "exit", as an unsignaled child does. */
  unkillable?: boolean;
}

function fakeServerProcess(options: FakeServerOptions) {
  const stdout = new PassThrough();
  // The real detached server spawns with stderr "ignore", so no stderr pipe exists.
  const stderr = null as unknown as import("node:stream").PassThrough;
  const emitter = new EventEmitter();
  const mutable = { killed: false, exitCode: null as number | null, signalCode: null as NodeJS.Signals | null };
  const child = Object.assign(emitter, {
    stdout,
    stderr,
    pid: 43210,
    kill: vi.fn((signal: NodeJS.Signals = "SIGTERM") => {
      if (options.unkillable) return false;
      mutable.killed = true;
      setImmediate(() => {
        mutable.signalCode = signal;
        emitter.emit("exit", null, signal);
      });
      return true;
    }),
    unref: vi.fn(),
  }) as unknown as import("node:child_process").ChildProcess & { kill: ReturnType<typeof vi.fn>; unref: ReturnType<typeof vi.fn> };
  Object.defineProperties(child, {
    killed: { get: () => mutable.killed, configurable: true },
    exitCode: { get: () => mutable.exitCode, configurable: true },
    signalCode: { get: () => mutable.signalCode, configurable: true },
  });
  if (options.spawnError !== undefined) {
    setImmediate(() => emitter.emit("error", options.spawnError));
  } else if (options.exitCode !== undefined && options.line === undefined) {
    setImmediate(() => {
      mutable.exitCode = options.exitCode ?? null;
      emitter.emit("exit", options.exitCode, null);
    });
  } else if (options.line !== undefined) {
    const delay = options.lineDelay ?? 0;
    setTimeout(() => {
      if (options.line) stdout.write(`${options.line}\n`);
      if (options.exitCode !== undefined && options.exitCode !== null) {
        setImmediate(() => {
          mutable.exitCode = options.exitCode ?? null;
          emitter.emit("exit", options.exitCode, null);
        });
      }
    }, delay);
  }
  return child;
}

function deps(overrides: {
  line?: string;
  exitCode?: number | null;
  lineDelay?: number;
  spawnError?: Error;
  unkillable?: boolean;
  env?: NodeJS.ProcessEnv;
  rexOpen?: (args: string[], env: NodeJS.ProcessEnv) => Promise<void>;
  timeoutMs?: number;
} = {}) {
  const spawned: Array<{ command: string; args: string[]; options: SpawnOptions }> = [];
  const child = fakeServerProcess(overrides);
  const rexOpen = overrides.rexOpen ?? vi.fn().mockResolvedValue(undefined);
  return {
    spawned,
    child,
    rexOpen,
    launch: (deepLink?: string) =>
      launchGhBrowser(deepLink, {
        env: overrides.env ?? {},
        timeoutMs: overrides.timeoutMs ?? 2_000,
        spawn: (command, args, options) => {
          spawned.push({ command, args, options });
          return child;
        },
        rexOpen,
      }),
  };
}

describe("quak gh browser launcher", () => {
  it("starts the loopback server and opens the returned URL through Rex", async () => {
    const { spawned, child, rexOpen, launch } = deps({ line: FAKE_LINE });
    await launch();
    expect(spawned).toEqual([{ command: resolveGhBrowserBinary({}), args: ["--web-root", resolveGhBrowserWebRoot({})], options: expect.objectContaining({ stdio: ["ignore", "pipe", "ignore"], detached: true }) }]);
    expect(spawned[0].options.env).toBeDefined();
    expect(child.stderr).toBeNull();
    expect(rexOpen).toHaveBeenCalledWith(["open", `http://127.0.0.1:49321/?token=${FAKE_TOKEN}`], {});
    expect(child.unref).toHaveBeenCalled();
    expect(child.kill).not.toHaveBeenCalled();
    expect(child.stdout?.destroyed).toBe(true);
  });

  it("passes QUAK_GH_BROWSER_BIN and QUAK_GH_WEB_ROOT overrides to the server", async () => {
    const directory = mkdtempSync(join(tmpdir(), "quak-gh-bin-"));
    const binary = join(directory, "quak-gh-browser");
    const webRoot = join(directory, "dist");
    writeFileSync(binary, "#!/bin/sh\n");
    const env = { QUAK_GH_BROWSER_BIN: binary, QUAK_GH_WEB_ROOT: webRoot };
    expect(resolveGhBrowserBinary(env)).toBe(binary);
    expect(resolveGhBrowserWebRoot(env)).toBe(webRoot);
    const { spawned, launch } = deps({ line: FAKE_LINE, env });
    await launch();
    expect(spawned).toEqual([{ command: binary, args: ["--web-root", webRoot], options: expect.objectContaining({ stdio: ["ignore", "pipe", "ignore"] }) }]);
  });

  it("falls back to the development release binary and built web root", () => {
    const binary = resolveGhBrowserBinary({});
    const webRoot = resolveGhBrowserWebRoot({});
    expect(binary.endsWith("quak-gh-browser")).toBe(true);
    expect(webRoot.endsWith(join("gh", "dist"))).toBe(true);
  });

  it("targets the configured Rex client and preserves deep-link selection", async () => {
    const env = { QUAK_REX_CLIENT: "work-mac" };
    const { rexOpen, launch } = deps({ line: FAKE_LINE, env });
    await launch("quak://gh/open?repo=quak%2Fsuite&number=42");
    expect(rexOpen).toHaveBeenCalledWith(
      ["-C", "work-mac", "open", `http://127.0.0.1:49321/?token=${FAKE_TOKEN}&repo=quak%2Fsuite&number=42`],
      env,
    );
  });

  it("rejects malformed startup lines and stops the server", async () => {
    for (const line of ["not json", JSON.stringify({ url: "http://127.0.0.1:1/", port: 1 }), JSON.stringify({ url: "ftp://x/", token: FAKE_TOKEN, port: 1 }), JSON.stringify({ url: "http://127.0.0.1:1/", token: "short", port: 1 }), JSON.stringify({ url: "http://127.0.0.1:1/", token: FAKE_TOKEN, port: 0 })]) {
      const { child, launch } = deps({ line });
      await expect(launch()).rejects.toThrow(/startup line/);
      expect(child.kill).toHaveBeenCalled();
      expect(child.unref).not.toHaveBeenCalled();
    }
  });

  it("times out when the server never prints its startup line", async () => {
    const { child, launch } = deps({ timeoutMs: 30 });
    await expect(launch()).rejects.toThrow(/did not start/);
    expect(child.kill).toHaveBeenCalled();
  });

  it("stops the server when it exits before printing its startup line", async () => {
    const { child, launch } = deps({ exitCode: 1 });
    await expect(launch()).rejects.toThrow(/exited before starting/);
    expect(child.kill).not.toHaveBeenCalled();
  });

  it("rejects promptly when spawn fails and the child cannot be signaled", async () => {
    const { child, launch } = deps({ spawnError: new Error("spawn quak-gh-browser ENOENT"), unkillable: true });
    const started = Date.now();
    await expect(launch()).rejects.toThrow(/Could not start the quak gh browser server: spawn quak-gh-browser ENOENT/);
    expect(Date.now() - started).toBeLessThan(GH_BROWSER_KILL_GRACE_MS);
    expect(child.kill).toHaveBeenCalled();
    expect(child.unref).not.toHaveBeenCalled();
  });

  it("stops the server when Rex cannot open the URL", async () => {
    const { child, launch } = deps({ line: FAKE_LINE, rexOpen: vi.fn().mockRejectedValue(new Error("Rex could not open the quak gh browser on the client.")) });
    await expect(launch()).rejects.toThrow(/Rex could not open/);
    expect(child.kill).toHaveBeenCalled();
    expect(child.unref).not.toHaveBeenCalled();
  });
});

describe("parseGhBrowserStartup", () => {
  it("accepts the server startup envelope", () => {
    expect(parseGhBrowserStartup(FAKE_LINE)).toEqual({ url: `http://127.0.0.1:49321/?token=${FAKE_TOKEN}`, token: FAKE_TOKEN, port: 49321 });
  });

  it("never leaks the token into error messages", () => {
    for (const line of ["garbage", JSON.stringify({ url: `http://127.0.0.1:1/?token=${FAKE_TOKEN}` }), JSON.stringify({ url: `http://127.0.0.1:1/?token=${FAKE_TOKEN}`, token: FAKE_TOKEN, port: 70000 })]) {
      let message = "";
      try { parseGhBrowserStartup(line); } catch (cause) { message = cause instanceof Error ? cause.message : String(cause); }
      expect(message).not.toContain(FAKE_TOKEN);
      expect(message).toBeTruthy();
    }
  });
});

describe("translateGhDeepLink", () => {
  const browserUrl = `http://127.0.0.1:49321/?token=${FAKE_TOKEN}`;

  it("copies repo and number onto the browser URL and keeps the token", () => {
    expect(translateGhDeepLink("quak://gh/open?repo=quak%2Fsuite&number=42", browserUrl))
      .toBe(`http://127.0.0.1:49321/?token=${FAKE_TOKEN}&repo=quak%2Fsuite&number=42`);
  });

  it("rejects non-GH and malformed deep links", () => {
    for (const link of ["quak://db/open?connection=local", "quak://gh/open?repo=quak%2Fsuite", "quak://gh/open?repo=quak%2Fsuite&number=0", "quak://gh/open?repo=bad&number=1"]) {
      expect(() => translateGhDeepLink(link, browserUrl)).toThrow();
    }
  });
});
