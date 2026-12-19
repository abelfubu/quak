import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const APPS = [
  { cask: "quak-db", file: "quak-db", name: "Quak DB", bundle: "Quak DB.app", description: "Keyboard-first PostgreSQL client" },
  { cask: "quak-gh", file: "quak-gh", name: "Quak GH", bundle: "Quak GH.app", description: "Keyboard-first GitHub inbox" },
  { cask: "quak-review", file: "quak-review", name: "Quak Review", bundle: "Quak Review.app", description: "Keyboard-first GitHub and agent review" },
] as const;
export const ROOT = fileURLToPath(new URL("..", import.meta.url));
export const HOMEBREW = join(ROOT, "packaging", "homebrew");
export const CASKS = join(HOMEBREW, "Casks");
export const FORMULAS = join(HOMEBREW, "Formula");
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

export function renderCask(app: (typeof APPS)[number], version: string, sha: string, repository = RELEASE_REPOSITORY) {
  return `cask "${app.cask}" do
  version "${version}"
  sha256 "${sha}"

  url "https://github.com/${repository}/releases/download/v#{version}/${app.file}_#{version}_aarch64.dmg"
  name "${app.name}"
  desc "${app.description}"
  homepage "https://github.com/${repository}"

  depends_on arch: :arm64
  depends_on macos: :monterey

  app "${app.bundle}"

  postflight_steps do
    run "/usr/bin/xattr", args: ["-dr", "com.apple.quarantine", "{{appdir}}/${app.bundle}"], must_succeed: false
  end
end
`;
}
export function renderFormula(version: string, sha: string, quakdbSha = sha, repository = RELEASE_REPOSITORY) {
  return `class Quak < Formula
  desc "Command-line launcher for the Quak macOS apps"
  homepage "https://github.com/${repository}"
  url "https://github.com/${repository}/releases/download/v${version}/quak-cli-${version}.tar.gz"
  sha256 "${sha}"
  license "MIT"

  depends_on :macos
  depends_on "node"

  resource "quakdb" do
    url "https://github.com/${repository}/releases/download/v${version}/quakdb"
    sha256 "${quakdbSha}"
  end

  def install
    libexec.install Dir["*"]
    (bin/"quak").write <<~EOS
      #!/bin/sh
      exec "#{formula_opt_bin("node")}/node" "#{libexec}/main.js" "$@"
    EOS
    chmod 0755, bin/"quak"
    resource("quakdb").stage { bin.install "quakdb" }
  end

  test do
    assert_match version.to_s, shell_output("#{bin}/quak version")
    assert_match "Query quak-db connections", shell_output("#{bin}/quakdb --help")
  end
end
`;
}
function read(path: string) { return existsSync(path) ? readFileSync(path, "utf8") : ""; }
function validateInput(version: string, sha256: string) {
  if (!/^\d+\.\d+\.\d+-beta\.\d+$/.test(version)) throw new Error("Use an unsigned beta version such as 0.1.0-beta.1");
  if (!/^[a-f0-9]{64}$/.test(sha256)) throw new Error("A SHA-256 hex digest is required");
}
function sha(path: string) { return createHash("sha256").update(readFileSync(path)).digest("hex"); }
export function syncExistingCasks(releaseDir: string) {
  if (!existsSync(releaseDir)) throw new Error(`Release assets not found: ${releaseDir}`);
  let checksums = "";
  const current = read(join(CASKS, "quak-review.rb"));
  const version = /version "([^"]+)"/.exec(current)?.[1];
  if (!version) throw new Error("Create quak-review.rb with a version before syncing");
  for (const app of APPS) {
    const file = join(releaseDir, asset(app.file, version));
    const sha256 = sha(file);
    validateInput(version, sha256);
    writeFileSync(join(CASKS, `${app.cask}.rb`), renderCask(app, version, sha256));
    checksums += `${sha256}  ${asset(app.file, version)}\n`;
  }
  const cli = join(releaseDir, `quak-cli-${version}.tar.gz`);
  const cliSha = sha(cli);
  const quakdb = join(releaseDir, "quakdb");
  const quakdbSha = sha(quakdb);
  mkdirSync(FORMULAS, { recursive: true });
  writeFileSync(join(FORMULAS, "quak.rb"), renderFormula(version, cliSha, quakdbSha));
  checksums += `${cliSha}  quak-cli-${version}.tar.gz\n${quakdbSha}  quakdb\n`;
  return checksums;
}
function packageAudit(allowStaleTap = false) {
  const casks = APPS.map((app) => join(CASKS, `${app.cask}.rb`));
  const formula = join(FORMULAS, "quak.rb");
  execFileSync("brew", ["style", ...casks, formula], { stdio: "inherit" });
  const taps = execFileSync("brew", ["tap"], { encoding: "utf8" });
  if (!taps.split(/\r?\n/).includes("abelfubu/tap")) {
    console.log("brew audit deferred until abelfubu/tap is tapped; local Ruby style checks passed.");
    return;
  }
  if (allowStaleTap) {
    console.log("Deferring tap audit until the new packages are published and brew update runs.");
    return;
  }
  for (const app of APPS) execFileSync("brew", ["audit", "--cask", app.cask, "--tap=abelfubu/tap"], { stdio: "inherit" });
  execFileSync("brew", ["audit", "--formula", "quak", "--tap=abelfubu/tap"], { stdio: "inherit" });
}
function validateRelease(releaseRepository: string) {
  const ownerRepository = execFileSync("gh", ["repo", "view", "--json", "nameWithOwner,isPrivate", "--jq", ".nameWithOwner + \" \" + (.isPrivate | tostring)"], { encoding: "utf8" }).trim();
  if (ownerRepository !== `${releaseRepository} false`) throw new Error(`Run from the public ${releaseRepository} repository`);
}
function publicAsset(releaseRepository: string, version: string, name: string) {
  const response = execFileSync("curl", ["-L", "--fail", "--silent", "--show-error", "-o", "/dev/null", "-w", "%{http_code}", `https://github.com/${releaseRepository}/releases/download/v${version}/${name}`], { encoding: "utf8" }).trim();
  if (response !== "200") throw new Error(`Missing or inaccessible release asset: ${name}`);
}
function download(releaseRepository: string, version: string, target: string) {
  execFileSync("gh", ["release", "download", `v${version}`, "--repo", releaseRepository, "--pattern", "*_aarch64.dmg", "--pattern", "quak-cli-*.tar.gz", "--pattern", "quakdb", "--dir", target, "--clobber"], { stdio: "inherit" });
  for (const app of APPS) publicAsset(releaseRepository, version, asset(app.file, version));
  publicAsset(releaseRepository, version, `quak-cli-${version}.tar.gz`);
  publicAsset(releaseRepository, version, "quakdb");
}
function publishTap(checksums: string, version: string) {
  const target = join(ROOT, ".dist", "homebrew-tap");
  mkdirSync(dirname(target), { recursive: true });
  rmSync(target, { recursive: true, force: true });
  execFileSync("gh", ["repo", "clone", TAP_REPOSITORY, target], { stdio: "inherit" });
  mkdirSync(join(target, "Casks"), { recursive: true });
  mkdirSync(join(target, "Formula"), { recursive: true });
  for (const app of APPS) writeFileSync(join(target, "Casks", `${app.cask}.rb`), readFileSync(join(CASKS, `${app.cask}.rb`)));
  writeFileSync(join(target, "Formula", "quak.rb"), readFileSync(join(FORMULAS, "quak.rb")));
  const readmePath = join(target, "README.md");
  const existingReadme = read(readmePath);
  if (!existingReadme.includes("## Quak")) {
    writeFileSync(readmePath, `${existingReadme.trimEnd()}\n\n## Quak\n\nUnsigned macOS beta applications. Install with \`brew install --cask abelfubu/tap/quak-review\`. Also available: \`quak-db\` and \`quak-gh\`. Install the launcher with \`brew install abelfubu/tap/quak\`. The apps are not notarized; macOS can show a Gatekeeper warning. \`quak gh\` and \`quak review\` require \`gh\` and \`gh auth login\`.\n`);
  }
  execFileSync("git", ["add", "."], { cwd: target, stdio: "inherit" });
  if (!execFileSync("git", ["status", "--porcelain"], { cwd: target, encoding: "utf8" }).trim()) return;
  execFileSync("git", ["commit", "-m", `quak ${version}`], { cwd: target, stdio: "inherit" });
  execFileSync("git", ["push"], { cwd: target, stdio: "inherit" });
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const options = parseArgs(process.argv.slice(2));
  if (options.check) { packageAudit(); process.exit(0); }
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
    checksums = syncExistingCasks(join(ROOT, ".dist", "release"));
  }
  packageAudit(options.publish === true);
  writeFileSync(join(HOMEBREW, "SHA256SUMS"), checksums);
  if (options.publish) {
    const version = /version "([^"]+)"/.exec(read(join(CASKS, "quak-review.rb")))![1];
    publishTap(checksums, version);
    execFileSync("brew", ["update"], { stdio: "inherit" });
    packageAudit();
  }
  console.log("Homebrew packages are ready.");
}
