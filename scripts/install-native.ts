import { cpSync, existsSync, renameSync, rmSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export type NativeApp = "db" | "gh" | "review";
export const NATIVE_APPS = {
  db: { name: "Quak DB", package: "@quak/db", directory: "apps/db", binary: "quak-db" },
  gh: { name: "Quak GH", package: "@quak/gh", directory: "apps/gh", binary: "quak-gh" },
  review: { name: "Quak Review", package: "@quak/review", directory: "apps/review", binary: "quak-review" },
} as const;

export function parseNativeInstallArgs(args: string[]): { apps: NativeApp[]; launch: boolean } {
  const launch = !args.includes("--no-launch");
  const names = args.filter((arg) => !arg.startsWith("--"));
  const unknownFlags = args.filter((arg) => arg.startsWith("--") && arg !== "--no-launch");
  if (unknownFlags.length) throw new Error(`Unknown option: ${unknownFlags[0]}`);
  if (names.length > 1) throw new Error("Choose one app, or use all");
  const requested = names[0] ?? "all";
  if (requested !== "all" && !(requested in NATIVE_APPS)) throw new Error("Use db, gh, review, or all");
  return { apps: requested === "all" ? ["db", "gh", "review"] : [requested as NativeApp], launch };
}

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const APPLICATIONS = "/Applications";

function run(command: string, args: string[], options: { capture?: boolean } = {}): string {
  const result = spawnSync(command, args, { cwd: ROOT, encoding: "utf8", stdio: options.capture ? ["ignore", "pipe", "pipe"] : "inherit" });
  if (result.status !== 0) throw new Error(`${command} ${args.join(" ")} failed${result.stderr ? `: ${result.stderr.trim()}` : ""}`);
  return options.capture ? result.stdout.trim() : "";
}

function processIds(binary: string): number[] {
  const result = spawnSync("pgrep", ["-x", binary], { encoding: "utf8" });
  if (result.status !== 0) return [];
  return result.stdout.split(/\s+/).filter(Boolean).map(Number);
}

function waitForExit(binary: string): void {
  for (let attempt = 0; attempt < 30; attempt += 1) {
    if (!processIds(binary).length) return;
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100);
  }
  throw new Error(`${binary} did not stop`);
}

function waitForStart(binary: string): number {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    const [pid] = processIds(binary);
    if (pid) return pid;
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100);
  }
  throw new Error(`${binary} did not launch`);
}

export function installNativeApp(key: NativeApp, launch = true): { name: string; version: string; commit: string; pid?: number } {
  if (process.platform !== "darwin" || process.arch !== "arm64") throw new Error("Native installation currently supports macOS Apple Silicon only");
  const app = NATIVE_APPS[key];
  const bundle = join(ROOT, app.directory, "src-tauri/target/release/bundle/macos", `${app.name}.app`);
  const destination = join(APPLICATIONS, `${app.name}.app`);
  const staging = join(APPLICATIONS, `.${app.name}.installing-${process.pid}.app`);
  const previous = join(APPLICATIONS, `.${app.name}.previous-${process.pid}.app`);

  run("pnpm", ["--filter", app.package, "exec", "tauri", "build", "--bundles", "app"]);
  if (!existsSync(bundle)) throw new Error(`Build did not produce ${bundle}`);
  if (existsSync(join(bundle, `${app.name}.app`))) throw new Error(`Nested app bundle detected in ${bundle}`);
  run("codesign", ["--verify", "--deep", "--strict", bundle]);
  const version = run("/usr/libexec/PlistBuddy", ["-c", "Print:CFBundleShortVersionString", join(bundle, "Contents/Info.plist")], { capture: true });
  const commit = run("git", ["rev-parse", "--short", "HEAD"], { capture: true });

  rmSync(staging, { recursive: true, force: true });
  rmSync(previous, { recursive: true, force: true });
  cpSync(bundle, staging, { recursive: true });
  run("codesign", ["--verify", "--deep", "--strict", staging]);
  for (const pid of processIds(app.binary)) {
    const result = spawnSync("kill", ["-TERM", String(pid)], { stdio: "inherit" });
    if (result.status !== 0) throw new Error(`Could not stop ${app.binary} (${pid})`);
  }
  waitForExit(app.binary);

  try {
    if (existsSync(destination)) renameSync(destination, previous);
    renameSync(staging, destination);
    rmSync(previous, { recursive: true, force: true });
  } catch (error) {
    rmSync(destination, { recursive: true, force: true });
    if (existsSync(previous)) renameSync(previous, destination);
    throw error;
  } finally {
    rmSync(staging, { recursive: true, force: true });
  }

  let pid: number | undefined;
  if (launch) {
    run("open", ["-a", destination]);
    pid = waitForStart(app.binary);
  }
  console.log(`Installed ${app.name} ${version} (${commit}) at ${destination}${pid ? `; pid ${pid}` : ""}`);
  return { name: app.name, version, commit, pid };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const { apps, launch } = parseNativeInstallArgs(process.argv.slice(2));
    for (const app of apps) installNativeApp(app, launch);
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}
