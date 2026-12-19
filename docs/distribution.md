# Distribution

## Beta policy

The first release is an **unsigned macOS beta for Apple Silicon**. It is not notarized. macOS can show a Gatekeeper warning. Do not disable Gatekeeper or remove quarantine attributes globally.

Homebrew installs three separate casks and an optional CLI formula:

```bash
brew tap abelfubu/tap
brew install --cask quak-db quak-gh quak-review
brew install abelfubu/tap/quak
```

`quak gh` and `quak review` require the GitHub CLI:

```bash
brew install gh
gh auth login
```

Homebrew manages beta updates. The casks do not claim in-app auto-update support. No telemetry is sent.

## Automated release

`.github/workflows/release.yml` runs on a `v*-beta.*` tag or through **Run workflow**. It:

1. Checks that the runner is ARM64 and all release versions match.
2. Installs dependencies and runs typechecks and unit tests.
3. Builds the self-contained CLI and three production DMGs.
4. Normalizes asset filenames and calculates SHA-256 checksums.
5. Creates a public GitHub prerelease.
6. Verifies every public download URL with unauthenticated `curl`.
7. Publishes the casks and formula to `abelfubu/homebrew-tap`.

The workflow needs `HOMEBREW_TAP_TOKEN` in **Settings → Secrets and variables → Actions**. Use a fine-grained PAT with **Contents: Read and write** for `abelfubu/homebrew-tap`. The default `GITHUB_TOKEN` cannot push another repository.

Before tagging, prepare and commit the version:

```bash
node --experimental-strip-types scripts/set-version.ts 0.1.0-beta.1
node --experimental-strip-types scripts/set-version.ts --check 0.1.0-beta.1
git add apps/cli packaging/homebrew
git commit -m "chore: release 0.1.0-beta.1"
git tag v0.1.0-beta.1
git push origin main --tags
```

Do not move a tag or change an asset after publishing its checksum.

## Release assets

Each prerelease contains:

```text
quak-db_0.1.0-beta.1_aarch64.dmg
quak-gh_0.1.0-beta.1_aarch64.dmg
quak-review_0.1.0-beta.1_aarch64.dmg
quak
SHA256SUMS
```

The CLI is bundled JavaScript with a Node shebang. Its formula declares a Node dependency. The GUI apps do not require Node at runtime.

## Manual fallback

Build on Apple Silicon:

```bash
pnpm install --frozen-lockfile
pnpm typecheck && pnpm test
pnpm --filter @quak/cli build
pnpm --filter @quak/db exec tauri build --bundles dmg
pnpm --filter @quak/gh exec tauri build --bundles dmg
pnpm --filter @quak/review exec tauri build --bundles dmg
node --experimental-strip-types scripts/collect-release.ts 0.1.0-beta.1
```

Create the prerelease and upload `.dist/release-0.1.0-beta.1/*`. Then authenticate with permission for the existing tap and run:

```bash
pnpm homebrew:sync --version 0.1.0-beta.1 --publish
```

The script requires the public `abelfubu/quak` repository. It preserves the existing tap README and unrelated packages. Canonical metadata lives in `packaging/homebrew/Casks`, `packaging/homebrew/Formula`, and `packaging/homebrew/SHA256SUMS`.

## Verify a clean installation

On a clean macOS machine, install from the tap and run the non-destructive verifier:

```bash
brew update
brew install --cask abelfubu/tap/quak-db abelfubu/tap/quak-gh abelfubu/tap/quak-review
bash scripts/verify-installed-apps.sh
```

The verifier checks that each app exists, has no nested bundle, passes `codesign --verify --deep --strict`, and has no quarantine attribute. It does not modify the apps or disable Gatekeeper.

Settings → Updates shows the version, source commit, and whether the build is development or production.

## Verified local native installs

Use the installer while developing on Apple Silicon. It builds the app, checks the complete ad-hoc signature, stops the actual executable (`quak-db`, `quak-gh`, or `quak-review`), stages the replacement, and verifies the launched process:

```bash
pnpm native:install review
pnpm native:install db
pnpm native:install gh
pnpm native:install all
```

Use `--no-launch` to install without opening the app. The command prints the bundle version and source commit. Do not use `pkill` with the display name (`Quak Review`); the executable name is `quak-review`.

For a clean-machine beta check, use a fresh Apple Silicon user account or VM with no existing quak processes or bundles. Install from the published tap, then run:

```bash
brew update
brew reinstall --cask quak-db quak-gh quak-review
brew reinstall abelfubu/tap/quak
codesign --verify --deep --strict "/Applications/Quak DB.app"
codesign --verify --deep --strict "/Applications/Quak GH.app"
codesign --verify --deep --strict "/Applications/Quak Review.app"
quak version
```

Record macOS version, installation source, Gatekeeper result, and the first-launch result. Do not treat a local launch as proof that a clean-machine install works.

## Application update checks

The three native apps check the public GitHub release list on startup when **Settings → Updates → Check for updates automatically** is enabled. The preference is stored per app. Prereleases are included because the suite is currently distributed as beta releases.

An available update shows the version, release notes, **Download update**, and **Copy Homebrew command**. The notification can be dismissed for the current session. The apps never download, install, or replace a running app automatically.

The settings dialog also has **Check now**, which works without the automatic preference. GitHub API failures do not block application startup.

## CLI

```bash
quak gh
quak gh nomoapp/nomo-server-app#11481
quak review gh nomoapp/nomo-server-app#11481
quak review nomoapp/nomo-server-app#11481  # alias
quak review agent task-id
quak db open local
quak version
```

The apps must be installed separately. Invalid PR references fail before launching an app. Inside Rex (`REX_BLOCK`, `REX_SESSION`, `REX_CLIENT`, or `QUAK_REX_CLIENT`), GUI commands use `rex open` on the client computer; set `QUAK_REX_CLIENT` to select a client. See `apps/cli/README.md` and `skills/quakreview/SKILL.md` for agent handoff examples.

## Unsigned installation

1. Open the app normally.
2. If macOS blocks it, right-click the app in Applications and select **Open**.
3. If needed, approve **System Settings → Privacy & Security → Open Anyway**.

A paid Apple Developer Program membership is required for Developer ID signing and notarization. Homebrew does not remove that requirement.

## Final release checklist

- Push the source and release tag to the public repository.
- Set `HOMEBREW_TAP_TOKEN`.
- Run the workflow and check all three DMG builds.
- Verify public asset URLs and `SHA256SUMS`.
- Run `pnpm homebrew:check`; with the tap installed, this also runs Homebrew audits.
- Test `brew install abelfubu/tap/quak` and `quak version`.
- Test each cask installation on a clean Apple Silicon machine.
- Test Gatekeeper instructions, `gh` missing/unauthenticated states, deep links, and app handoffs.
- Confirm local settings and drafts survive `brew upgrade`.
- Keep the release marked as a prerelease during the beta.
