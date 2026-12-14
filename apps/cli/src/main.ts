#!/usr/bin/env node
import { spawn } from "node:child_process";
import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const VERSION = "0.1.0-beta.1";
export const APPS = {
  db: { bundle: "com.quak.db", name: "quak db" },
  gh: { bundle: "com.quak.gh", name: "quak gh" },
  review: { bundle: "com.quak.review", name: "quak review" },
} as const;
export type AppName = keyof typeof APPS;
export type Command = { app: AppName; url?: string } | { message: string };

export const HELP = `quak ${VERSION}

Usage:
  quak db [connection]              Open quak db, optionally with a connection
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
export const launch: Launch = (app, url) => new Promise((resolve, reject) => {
  if (process.platform !== "darwin") return reject(new Error("The quak app launcher currently supports macOS only"));
  const args = ["-b", APPS[app].bundle];
  if (url) args.push(url);
  const child = spawn("open", args, { stdio: ["ignore", "ignore", "pipe"] });
  let stderr = "";
  child.stderr.on("data", (chunk) => { stderr += chunk; });
  child.on("error", reject);
  child.on("close", (code) => code === 0
    ? resolve()
    : reject(new Error(stderr.trim() || `Could not open ${APPS[app].name}. Is the app installed?`)));
});

export async function run(argv: string[], open: Launch = launch) {
  const command = resolveCommand(argv);
  if ("message" in command) {
    console.log(command.message);
    return;
  }
  await open(command.app, command.url);
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  run(process.argv.slice(2)).catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
