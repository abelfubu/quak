import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const APPS = [
  { cask: "quak-db", file: "quak-db", name: "quak db", bundle: "quak db.app", description: "Keyboard-first PostgreSQL client" },
  { cask: "quak-gh", file: "quak-gh", name: "quak gh", bundle: "quak gh.app", description: "Keyboard-first GitHub inbox" },
  { cask: "quak-review", file: "quak-review", name: "quak review", bundle: "quak review.app", description: "Keyboard-first GitHub and agent review" },
] as const;
export const ROOT = fileURLToPath(new URL("..", import.meta.url));
export const CASKS = join(ROOT, "packaging", "homebrew", "Casks");
export const TAP_REPOSITORY = "abelfubu/homebrew-tap";
const RELEASE_REPOSITORY = "abelfubu/quak";
const asset = (file: string, version: string) => `${file}_${version}_aarch64.dmg`;

export function parseArgs(args: string[]) {
  const options: { version?: string; publish?: boolean; check?: boolean } = {};
  for (let index = 0; index < args.length; index++) {
    if (args[index] === "--version") options.version = args[++index];
    else if (args[index] === "--publish") options.publish = true;
    else if (args[index] === "--check") options.check = true;
    else throw new Error(`Unknown argument: ${args[index]}`);
  }
  return options;
}

function stableCask(app: (typeof APPS)[number], version: string, sha: string, repository: string) {
  return `cask "${app.cask}" do
  version "${version}"
  sha256 "${sha}"

  url "https://github.com/${repository}/releases/download/v#{version}/${app.file}_#{version}_aarch64.dmg"
  name "${app.name}"
  desc "${app.description}"
  homepage "https://github.com/${repository}"

  auto_updates true
  depends_on arch: :arm64
  depends_on macos: :monterey

  app "${app.bundle}"
end
`;
}
export function renderCask(app: (typeof APPS)[number], version: string, sha: string, releaseRepository = RELEASE_REPOSITORY) {
  return stableCask(app, version, sha, releaseRepository);
}
function read(path: string) { return existsSync(path) ? readFileSync(path, "utf8") : ""; }
function validateInput(version: string, sha256: string) {
  if (!/^\d+\.\d+\.\d+-beta\.\d+$/.test(version)) throw new Error("Use an unsigned beta version such as 0.1.0-beta.1");
  if (!/^[a-f0-9]{64}$/.test(sha256)) throw new Error("A SHA-256 hex digest is required");
}
export function syncExistingCasks(releaseDir: string) {
  if (!existsSync(releaseDir)) throw new Error(`Release assets not found: ${releaseDir}`);
  let checksums = "";
  for (const app of APPS) {
    const current = read(join(CASKS, `${app.cask}.rb`));
    const version = /version "([^"]+)"/.exec(current)?.[1];
    if (!version) throw new Error(`Create ${app.cask}.rb with a version before syncing`);
    const file = join(releaseDir, asset(app.file, version));
    const sha256 = createHash("sha256").update(readFileSync(file)).digest("hex");
    validateInput(version, sha256);
    writeFileSync(join(CASKS, `${app.cask}.rb`), renderCask(app, version, sha256));
    checksums += `${sha256}  ${asset(app.file, version)}\n`;
  }
  return checksums;
}
function caskAudit() {
  const paths = APPS.map((app) => join(CASKS, `${app.cask}.rb`));
  execFileSync("brew", ["style", ...paths], { stdio: "inherit" });
  const taps = execFileSync("brew", ["tap"], { encoding: "utf8" });
  if (taps.split(/\r?\n/).includes("abelfubu/quak")) {
    for (const app of APPS) execFileSync("brew", ["audit", "--cask", app.cask, "--tap=abelfubu/quak"], { stdio: "inherit" });
  } else {
    console.log("brew audit deferred until abelfubu/quak is tapped; local Ruby style checks passed.");
  }
}
function validateRelease(releaseRepository: string) {
  const ownerRepository = execFileSync("gh", ["repo", "view", "--json", "nameWithOwner,isPrivate", "--jq", ".nameWithOwner + \" \" + (.isPrivate | tostring)"], { encoding: "utf8" }).trim();
  if (ownerRepository !== `${releaseRepository} false`) throw new Error(`Run from the public ${releaseRepository} repository`);
}
function download(releaseRepository: string, version: string, target: string) {
  execFileSync("gh", ["release", "download", `v${version}`, "--repo", releaseRepository, "--pattern", "*_aarch64.dmg", "--dir", target], { stdio: "inherit" });
  for (const app of APPS) {
    const file = join(target, asset(app.file, version));
    const response = execFileSync("curl", ["-L", "--fail", "--silent", "--show-error", "-o", "/dev/null", "-w", "%{http_code}", `https://github.com/${releaseRepository}/releases/download/v${version}/${asset(app.file, version)}`], { encoding: "utf8" }).trim();
    if (response !== "200" || !existsSync(file)) throw new Error(`Missing or inaccessible release asset: ${asset(app.file, version)}`);
  }
}
function publishTap(checksums: string, version: string) {
  const target = join(ROOT, ".dist", "homebrew-tap");
  mkdirSync(dirname(target), { recursive: true });
  execFileSync("gh", ["repo", "clone", TAP_REPOSITORY, target], { stdio: "inherit" });
  mkdirSync(join(target, "Casks"), { recursive: true });
  for (const app of APPS) writeFileSync(join(target, "Casks", `${app.cask}.rb`), readFileSync(join(CASKS, `${app.cask}.rb`)));
  const readmePath = join(target, "README.md");
  const existingReadme = read(readmePath);
  if (!existingReadme.includes("## Quak")) {
    writeFileSync(readmePath, `${existingReadme.trimEnd()}\n\n## Quak\n\nUnsigned macOS beta applications. Install with \`brew install --cask abelfubu/tap/quak-review\`. Also available: \`quak-db\` and \`quak-gh\`. The apps are not notarized; macOS can show a Gatekeeper warning. \`quak gh\` and \`quak review\` require \`gh\` and \`gh auth login\`.\n`);
  }
  execFileSync("git", ["add", "."], { cwd: target, stdio: "inherit" });
  if (!execFileSync("git", ["status", "--porcelain"], { cwd: target, encoding: "utf8" }).trim()) return;
  execFileSync("git", ["commit", "-m", `quak ${version}`], { cwd: target, stdio: "inherit" });
  execFileSync("git", ["push"], { cwd: target, stdio: "inherit" });
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const options = parseArgs(process.argv.slice(2));
  if (options.check) { caskAudit(); process.exit(0); }
  let checksums: string;
  if (options.version) {
    validateInput(options.version, "0".repeat(64));
    const releaseRepository = process.env.QUAK_RELEASE_REPOSITORY ?? RELEASE_REPOSITORY;
    if (releaseRepository !== RELEASE_REPOSITORY) throw new Error(`Only ${RELEASE_REPOSITORY} releases are supported`);
    validateRelease(releaseRepository);
    const releaseDir = join(ROOT, ".dist", `release-${options.version}`);
    mkdirSync(releaseDir, { recursive: true });
    download(releaseRepository, options.version, releaseDir);
    checksums = syncExistingCasks(releaseDir);
  } else {
    const releaseDir = join(ROOT, ".dist", "release");
    checksums = syncExistingCasks(releaseDir);
  }
  caskAudit();
  writeFileSync(join(CASKS, "SHA256SUMS"), checksums);
  if (options.publish) {
    const version = /version "([^"]+)"/.exec(read(join(CASKS, "quak-review.rb")))![1];
    publishTap(checksums, version);
  }
  console.log("Homebrew casks are ready.");
}
