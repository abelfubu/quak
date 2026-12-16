import { execFileSync } from "node:child_process";
import { copyFileSync, chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const version = process.argv[2];
if (!version || !/^\d+\.\d+\.\d+-beta\.\d+$/.test(version)) throw new Error("A beta release version is required");
const target = join(ROOT, ".dist", `release-${version}`);
mkdirSync(target, { recursive: true });
const apps = [
  ["quak-db", "apps/db/src-tauri/target/release/bundle/dmg"],
  ["quak-gh", "apps/gh/src-tauri/target/release/bundle/dmg"],
  ["quak-review", "apps/review/src-tauri/target/release/bundle/dmg"],
] as const;
let checksums = "";
for (const [name, directory] of apps) {
  if (!existsSync(join(ROOT, directory))) throw new Error(`Missing DMG bundle directory: ${directory}`);
  const files = readdirSync(join(ROOT, directory)).filter((file) => file.endsWith(".dmg"));
  if (files.length !== 1) throw new Error(`Expected one DMG in ${directory}; found ${files.length}`);
  const source = join(ROOT, directory, files[0]);
  const destination = join(target, `${name}_${version}_aarch64.dmg`);
  copyFileSync(source, destination);
  const sha = createHash("sha256").update(readFileSync(destination)).digest("hex");
  checksums += `${sha}  ${name}_${version}_aarch64.dmg\n`;
}
const cli = join(ROOT, "apps/cli/dist/main.js");
if (!existsSync(cli)) throw new Error("Build @quak/cli before collecting release assets");
if (!readFileSync(cli, "utf8").startsWith("#!/usr/bin/env node")) throw new Error("CLI launcher lost its shebang");
const cliTarget = join(target, `quak-cli-${version}.tar.gz`);
execFileSync("tar", ["-czf", cliTarget, "-C", join(ROOT, "apps/cli/dist"), "."]);
checksums += `${createHash("sha256").update(readFileSync(cliTarget)).digest("hex")}  quak-cli-${version}.tar.gz\n`;
const quakdb = join(ROOT, "apps/db/src-tauri/target/release/quakdb");
if (!existsSync(quakdb)) throw new Error("Build the quakdb binary before collecting release assets");
const quakdbTarget = join(target, "quakdb");
copyFileSync(quakdb, quakdbTarget);
chmodSync(quakdbTarget, 0o755);
checksums += `${createHash("sha256").update(readFileSync(quakdbTarget)).digest("hex")}  quakdb\n`;
writeFileSync(join(target, "SHA256SUMS"), checksums);
console.log(`Collected five release assets in ${target}`);
