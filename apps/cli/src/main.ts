#!/usr/bin/env node
import { spawn, spawnSync } from "node:child_process";
import { existsSync, realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const VERSION = "0.1.0-beta.1";
export const APPS = {
  db: { bundle: "com.quak.db", name: "quak db", path: "/Applications/quak-db.app" },
  gh: { bundle: "com.quak.gh", name: "quak gh", path: "/Applications/quak-gh.app" },
  review: { bundle: "com.quak.review", name: "quak review", path: "/Applications/quak-review.app" },
} as const;
export type AppName = keyof typeof APPS;
export type Command = { app: AppName; url?: string } | { database: string[] } | { message: string };

export const HELP = `quak ${VERSION}

Usage:
  quak db open [connection]           Open quak db in a macOS graphical session
  quak db connections list           List saved database connections (headless)
  quak db query -c CONNECTION SQL    Run SQL through the headless quakdb CLI
  quak db tables -c CONNECTION       List tables (headless)
  quak gh [owner/repo#number]       Open quak gh, optionally selecting a PR
  quak review [owner/repo#number]   Open a GitHub PR in quak review
  quak review agent <id> [origin]   Open an agent review handoff
  quak version                     Print the CLI version

The apps must be installed separately. quak gh and quak review require gh auth login.`;

export function parsePr(value: string) {
  const match = /^([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)#([1-9]\d*)$/.exec(value);
  if (!match) throw new Error("Expected a pull request such as owner/repo#123");
  return { repo: match[1], number: Number(match[2]) };
}

export function resolveCommand(argv: string[]): Command {
  const [command, target, extra, origin, ...rest] = argv;
  if (!command || command === "help" || command === "--help" || command === "-h") return { message: HELP };
  if (command === "version" || command === "--version" || command === "-v") {
    if (target) throw new Error("quak version takes no arguments");
    return { message: VERSION };
  }
  if (!(command in APPS)) throw new Error(`Unknown command: ${command}. Run quak help.`);
  const app = command as AppName;
  if (app === "review" && target === "agent") {
    if (!extra || rest.length) throw new Error("Usage: quak review agent <id> [origin]");
    const url = new URL("quak://review/open");
    url.searchParams.set("source", "agent");
    url.searchParams.set("review", extra);
    url.searchParams.set("origin", origin ?? "quak");
    url.searchParams.set("title", `Agent ${extra}`);
    return { app, url: url.toString() };
  }
  if (app === "db" && target !== "open") {
    if (!target || target === "help") return { message: HELP };
    return { database: argv.slice(1) };
  }
  if (app === "db" && target === "open") {
    if (rest.length) throw new Error("Too many arguments for quak db open");
    if (!extra) return { app };
    const url = new URL("quak://db/open");
    url.searchParams.set("connection", extra);
    return { app, url: url.toString() };
  }
  if (rest.length || (target && extra)) throw new Error(`Too many arguments for quak ${app}`);
  if (!target) return { app };
  const url = new URL(`quak://${app}/open`);
  if (app === "db") url.searchParams.set("connection", target);
  else {
    const pr = parsePr(target);
    url.searchParams.set("repo", pr.repo);
    url.searchParams.set("number", String(pr.number));
    if (app === "review") url.searchParams.set("source", "github");
  }
  return { app, url: url.toString() };
}

export type Launch = (app: AppName, url?: string) => Promise<void>;
export const launch: Launch = async (app, url) => {
  if (process.platform !== "darwin") throw new Error("The quak app launcher currently supports macOS only");
  const config = APPS[app];
  const args = url ? [url] : [];
  const byBundle = spawnSync("open", ["-b", config.bundle, ...args], { stdio: "ignore" });
  const byPath = byBundle.status !== 0 && existsSync(config.path)
    ? spawnSync("open", ["-a", config.path, ...args], { stdio: "ignore" })
    : undefined;
  if (byBundle.status !== 0 && byPath?.status !== 0) {
    throw new Error(`Could not open ${config.name}. Install it with: brew install --cask abelfubu/tap/${app}`);
  }
};

export type DatabaseLaunch = (args: string[]) => Promise<void>;
export const runDatabase: DatabaseLaunch = (args) => new Promise((resolve, reject) => {
  const developmentBinary = fileURLToPath(new URL("../../db/src-tauri/target/release/quakdb", import.meta.url));
  const binary = process.env.QUAKDB_BIN || (existsSync(developmentBinary) ? developmentBinary : "quakdb");
  const child = spawn(binary, args, { stdio: "inherit" });
  child.on("error", () => reject(new Error("quakdb is unavailable. Reinstall with: brew reinstall abelfubu/tap/quak")));
  child.on("close", (code) => { process.exitCode = code ?? 1; resolve(); });
});

export async function run(argv: string[], open: Launch = launch, database: DatabaseLaunch = runDatabase) {
  const command = resolveCommand(argv);
  if ("message" in command) {
    console.log(command.message);
    return;
  }
  if ("database" in command) return database(command.database);
  await open(command.app, command.url);
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  run(process.argv.slice(2)).catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
