import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const args = process.argv.slice(2);
const check = args[0] === "--check";
const version = args[check ? 1 : 0];
if (!version || !/^\d+\.\d+\.\d+-beta\.\d+$/.test(version)) throw new Error("Use a version such as 0.1.0-beta.1");
const packagePath = join(ROOT, "apps/cli/package.json");
const cliPath = join(ROOT, "apps/cli/src/main.ts");
const packageJson = JSON.parse(readFileSync(packagePath, "utf8"));
const cli = readFileSync(cliPath, "utf8");
const releaseVersionPath = join(ROOT, "packages/ui/src/release-version.ts");
const releaseVersion = readFileSync(releaseVersionPath, "utf8");
if (check) {
  if (packageJson.version !== version) throw new Error(`apps/cli/package.json has ${packageJson.version}; run node scripts/set-version.ts ${version}`);
  if (!cli.includes(`export const VERSION = "${version}";`)) throw new Error("CLI VERSION does not match the release");
  if (!releaseVersion.includes(`QUAK_RELEASE_VERSION = "${version}"`)) throw new Error("Native release version does not match the release");
  for (const app of ["quak-db", "quak-gh", "quak-review"]) {
    const cask = readFileSync(join(ROOT, `packaging/homebrew/Casks/${app}.rb`), "utf8");
    if (!cask.includes(`version "${version}"`)) throw new Error(`${app} does not match ${version}; run scripts/set-version.ts`);
  }
  const formula = readFileSync(join(ROOT, "packaging/homebrew/Formula/quak.rb"), "utf8");
  if (!formula.includes(`version "${version}"`) || !formula.includes(`releases/download/v${version}/quak-cli-${version}.tar.gz"`) || !formula.includes(`releases/download/v${version}/quakdb"`)) throw new Error("quak formula version or download URL does not match the release");
  console.log(`Release version ${version} is aligned.`);
} else {
  packageJson.version = version;
  writeFileSync(packagePath, `${JSON.stringify(packageJson, null, 2)}\n`);
  writeFileSync(cliPath, cli.replace(/export const VERSION = "[^"]+";/, `export const VERSION = "${version}";`));
  writeFileSync(releaseVersionPath, `export const QUAK_RELEASE_VERSION = "${version}";\n`);
  for (const app of ["quak-db", "quak-gh", "quak-review"]) {
    const path = join(ROOT, `packaging/homebrew/Casks/${app}.rb`);
    const cask = readFileSync(path, "utf8").replace(/version "[^"]+"/, `version "${version}"`).replace(/sha256 "[a-f0-9]{64}"/, `sha256 "${"0".repeat(64)}"`);
    writeFileSync(path, cask);
  }
  const formulaPath = join(ROOT, "packaging/homebrew/Formula/quak.rb");
  const formula = readFileSync(formulaPath, "utf8").replace(/version "[^"]+"/, `version "${version}"`).replace(/sha256 "[a-f0-9]{64}"/g, `sha256 "${"0".repeat(64)}"`).replace(/releases\/download\/v[^/]+\/quak(?:-cli(?:-[^"/]+)?\.tar\.gz)?"/, `releases/download/v${version}/quak-cli-${version}.tar.gz"`).replace(/releases\/download\/v[^/]+\/quakdb"/, `releases/download/v${version}/quakdb"`);
  writeFileSync(formulaPath, formula);
  console.log(`Prepared ${version}. Commit this version before tagging.`);
}
