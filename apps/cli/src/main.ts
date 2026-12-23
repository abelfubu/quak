#!/usr/bin/env node
import { spawn, spawnSync } from "node:child_process";
import { existsSync, realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseSkillArgs, runSkill, type SkillOptions, type SkillName } from "./skills.js";
import { fetchAgentReview, parseFeedbackArgs, parseRemoteReviewArgs, sendReviewFeedback, type FeedbackOptions, type RemoteReviewFetch, type RemoteReviewOptions } from "./remote.js";
import { parseServeArgs, serveReview, type ServeOptions } from "./serve.js";
import { formatFeedback, parseFeedbackWaitArgs, waitForFeedback, type FeedbackWaitOptions } from "./feedback.js";
import { createGitReview, parseCreateReviewArgs, type CreateReviewOptions } from "./git-review.js";
import { parseInspectArgs, readLocalReview, reviewDiff, reviewFiles, reviewSummary, type InspectOptions } from "./inspect.js";
import { launchGhBrowser } from "./gh-browser.js";

export const VERSION = "0.1.0-beta.8";
export const APPS = {
  db: { bundle: "com.abelfubu.quak-db", name: "Quak DB", path: "/Applications/Quak DB.app" },
  gh: { bundle: "com.quak.gh", name: "Quak GH", path: "/Applications/Quak GH.app" },
  review: { bundle: "com.quak.review", name: "Quak Review", path: "/Applications/Quak Review.app" },
} as const;
export type AppName = keyof typeof APPS;
export type Command = { app: AppName; url?: string } | { database: string[] } | { skill: SkillOptions } | { remoteReview: RemoteReviewOptions } | { createReview: CreateReviewOptions } | { feedback: FeedbackOptions } | { feedbackWait: FeedbackWaitOptions } | { inspect: { kind: "summary" | "files" | "diff"; options: InspectOptions } } | { serve: ServeOptions } | { message: string };

export const HELP = `quak ${VERSION}

Usage:
  quak db open [connection]           Open quak db in a macOS graphical session
  quak db connections list           List saved database connections (headless)
  quak db query -c CONNECTION -q SQL  Run SQL through the headless quakdb CLI
                                      (positional SQL is also accepted)
  quak db tables -c CONNECTION       List tables (headless)
  quak gh [owner/repo#number]       Open Quak GH, optionally selecting a PR
  quak review gh owner/repo#number  Open a GitHub PR in Quak Review
  quak review owner/repo#number     Alias for quak review gh
  quak review create --base REV --id ID [--head REV] [--open] [--force]
Create and optionally open a review from a Git range
quak review agent <id> [origin]   Open an agent review handoff
  quak review agent --from-url <url> --id <id> [--client pi]
                                  Download, validate, install, and open
  quak review agent --remote HOST --id <id> [--client pi]
                                  Start Rex forward, download, and open
  quak review serve --host HOST --id <id>
                                  Serve one local agent review download
  quak review feedback --id <id> --to HOST
                                  Return local agent feedback over Rex
  quak review feedback wait --id <id> [--json] [--timeout 30m]
                                  Wait for structured agent feedback
  quak review summary --id <id>    Print only review stats and next commands
  quak review files --id <id>      List changed files without patches
  quak review diff --id <id> --file PATH
                                  Print one selected patch only
  quak review skill --harness pi    Install the Review agent skill
  quak version                     Print the CLI version

Integration:
  Inside Rex, launch commands use rex open on the client automatically.
  Inside Rex, quak gh starts the loopback browser server and opens its URL
  on the client (set QUAK_GH_BROWSER_BIN / QUAK_GH_WEB_ROOT to override).
  Set REX_CLIENT or QUAK_REX_CLIENT to select a specific Rex client.
  Agent artifacts live at ~/.quak/reviews/<id>.json on the review machine.

The apps must be installed separately. Quak GH and Quak Review require gh auth login.`;

export function parsePr(value: string) {
  const match = /^([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)#([1-9]\d*)$/.exec(value);
  if (!match) throw new Error("Expected a pull request such as owner/repo#123");
  return { repo: match[1], number: Number(match[2]) };
}

export function agentReviewUrl(id: string, origin: string) {
  const url = new URL("quak://review/open");
  url.searchParams.set("source", "agent");
  url.searchParams.set("review", id);
  url.searchParams.set("origin", origin);
  url.searchParams.set("title", `Agent ${id}`);
  return url.toString();
}

export function resolveCommand(argv: string[]): Command {
  const [command, target, extra, origin, ...rest] = argv;
  if (!command || command === "help" || command === "--help" || command === "-h") return { message: HELP };
  if (command === "version" || command === "--version" || command === "-v") {
    if (target) throw new Error("quak version takes no arguments");
    return { message: VERSION };
  }
  if (command === "skills") return { skill: parseSkillArgs(argv.slice(1)) };
  if (!(command in APPS)) throw new Error(`Unknown command: ${command}. Run quak help.`);
  const app = command as AppName;
  if (target === "skill") return { skill: parseSkillArgs(argv.slice(2), `quak${app}` as SkillName) };
  if (target === "help" || target === "--help" || target === "-h") return { message: HELP };
  if (app === "review" && target === "gh") {
    if (!extra || origin || rest.length) throw new Error("Usage: quak review gh owner/repo#number");
    return resolveCommand(["review", extra]);
  }
  if (app === "review" && target === "create") return { createReview: parseCreateReviewArgs(argv.slice(2)) };
if (app === "review" && target === "serve") return { serve: parseServeArgs(argv.slice(2)) };
  if (app === "review" && target === "feedback" && extra === "wait") return { feedbackWait: parseFeedbackWaitArgs(argv.slice(3)) };
  if (app === "review" && target === "feedback") return { feedback: parseFeedbackArgs(argv.slice(2)) };
  if (app === "review" && (target === "summary" || target === "files" || target === "diff")) {
    return { inspect: { kind: target, options: parseInspectArgs(argv.slice(2), target === "diff") } };
  }
  if (app === "review" && target === "agent") {
    if (extra?.startsWith("--")) return { remoteReview: parseRemoteReviewArgs(argv.slice(2)) };
    if (!extra || rest.length) throw new Error("Usage: quak review agent <id> [origin]");
    return { app, url: agentReviewUrl(extra, origin ?? "quak") };
  }
  if (app === "db" && target !== "open") {
    if (!target || target === "help") return { message: HELP };
    const database = argv.slice(1);
    if (database[0] === "query" && !database.some((arg) => arg === "-q" || arg === "--query")) {
      const connection = database.findIndex((arg) => arg === "-c" || arg === "--connection");
      const sql = connection + 2;
      if (connection >= 0 && database[sql] && !database[sql].startsWith("-")) {
        database.splice(sql, 0, "-q");
      }
    }
    return { database };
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

export function rexClient(env: NodeJS.ProcessEnv = process.env) {
  return env.QUAK_REX_CLIENT || env.REX_CLIENT || undefined;
}

export function shouldUseRex(env: NodeJS.ProcessEnv = process.env) {
  return Boolean(rexClient(env) || env.REX_BLOCK || env.REX_SESSION);
}

export function rexArgs(app: AppName, url: string | undefined, env: NodeJS.ProcessEnv = process.env) {
  const client = rexClient(env);
  return [...(client ? ["-C", client] : []), "open", url ?? APPS[app].path];
}

export const launch: Launch = async (app, url) => {
  const config = APPS[app];
  if (shouldUseRex()) {
    if (app === "gh") { await launchGhBrowser(url); return; }
    const byRex = spawnSync("rex", rexArgs(app, url), { stdio: "ignore" });
    if (byRex.status === 0) return;
    if (process.platform !== "darwin") {
      throw new Error(`Rex could not open ${config.name} on the client`);
    }
  }
  if (process.platform !== "darwin") throw new Error("The quak app launcher currently supports macOS or Rex");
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

export async function run(argv: string[], open: Launch = launch, database: DatabaseLaunch = runDatabase, fetchReview: RemoteReviewFetch = fetchAgentReview) {
  const command = resolveCommand(argv);
  if ("message" in command) {
    console.log(command.message);
    return;
  }
  if ("database" in command) return database(command.database);
  if ("skill" in command) {
    console.log(runSkill(command.skill));
    return;
  }
  if ("createReview" in command) {
const result = createGitReview(command.createReview);
console.log(`Created ${command.createReview.id} → ${result.path} (${result.files} files)`);
if (command.createReview.open) await open("review", agentReviewUrl(command.createReview.id, command.createReview.origin));
return;
}
if ("remoteReview" in command) {
    const path = await fetchReview(command.remoteReview);
    console.log(`Installed ${command.remoteReview.id} → ${path}`);
    await open("review", agentReviewUrl(command.remoteReview.id, command.remoteReview.origin));
    return;
  }
  if ("feedback" in command) {
    console.log(`Feedback sent → ${await sendReviewFeedback(command.feedback)}`);
    return;
  }
  if ("feedbackWait" in command) {
    const artifact = await waitForFeedback(command.feedbackWait);
    console.log(formatFeedback(artifact, command.feedbackWait.json));
    return;
  }
  if ("inspect" in command) {
    const artifact = readLocalReview(command.inspect.options.id);
    console.log(command.inspect.kind === "summary" ? reviewSummary(artifact) : command.inspect.kind === "files" ? reviewFiles(artifact) : reviewDiff(artifact, command.inspect.options.file!));
    return;
  }
  if ("serve" in command) return serveReview(command.serve);
  await open(command.app, command.url);
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  run(process.argv.slice(2)).catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
