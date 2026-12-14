# Distribution

## Beta policy

The first release is an **unsigned macOS beta for Apple Silicon**. It is not notarized. macOS can show a Gatekeeper warning. Do not tell users to disable Gatekeeper or remove quarantine attributes globally.

Separate casks install `quak db`, `quak gh`, and `quak review`. One GitHub release uses the tag `v0.1.0-beta.1` and shared release notes. Update notifications require user confirmation. No telemetry is sent.

`quak gh` and `quak review` require the GitHub CLI:

```bash
brew install gh
gh auth login
```

## Release assets

Build each app on Apple Silicon with its production frontend:

```bash
pnpm --filter @quak/db exec tauri build --bundles dmg
pnpm --filter @quak/gh exec tauri build --bundles dmg
pnpm --filter @quak/review exec tauri build --bundles dmg
```

Upload these assets to `https://github.com/abelfubu/quak/releases/tag/v0.1.0-beta.1`:

```text
quak-db_0.1.0-beta.1_aarch64.dmg
quak-gh_0.1.0-beta.1_aarch64.dmg
quak-review_0.1.0-beta.1_aarch64.dmg
SHA256SUMS
```

Generate checksums from the three final DMG files:

```bash
shasum -a 256 quak-db_0.1.0-beta.1_aarch64.dmg quak-gh_0.1.0-beta.1_aarch64.dmg quak-review_0.1.0-beta.1_aarch64.dmg > SHA256SUMS
```

Do not change a DMG after publishing its checksum or cask.

## Homebrew tap

The canonical casks live in `packaging/homebrew/Casks` in the main repository. `scripts/sync-homebrew-tap.ts` updates them from release metadata and publishes the casks to your existing **abelfubu/homebrew-tap**.

Authenticate with contents permission for the existing tap, then sync and publish:

```bash
pnpm homebrew:sync --version 0.1.0-beta.1 --publish
```

The script requires `abelfubu/quak` as the release repository so untrusted forks cannot redirect downloads. Each DMG URL must return HTTP 200 before the tap is published.

The publisher adds or updates only:

```text
Casks/quak-db.rb
Casks/quak-gh.rb
Casks/quak-review.rb
```

It preserves the existing tap README and other applications. Release checksums remain in `packaging/homebrew/SHA256SUMS`.

The casks use `auto_updates true` because the applications will provide confirmed update notifications. Quak preferences and drafts are not removed by `zap` by default.

The current development machine also has a local tap at `.dist/homebrew-quak-local`, registered as `abelfubu/quak`. This permits full `brew audit` checks before the public repository and release assets exist.

Users install with:

```bash
brew tap abelfubu/tap
brew trust abelfubu/tap # Trust only after inspecting your own tap.
brew install --cask quak-review
# Optional:
brew install --cask quak-db quak-gh
```

Updates use:

```bash
brew update && brew upgrade --cask quak-review
```

## Unsigned installation

After Homebrew installation:

1. Open the app normally.
2. If macOS blocks it, right-click the app in Applications and select **Open**.
3. If needed, approve **System Settings → Privacy & Security → Open Anyway**.

A paid Apple Developer Program membership is required for Developer ID signing and notarization. Homebrew does not remove that requirement.

## Release checklist

- Run workspace typechecks and tests.
- Run the Tauri production builds on Apple Silicon.
- Test installation on a clean machine without development tools.
- Test `gh` missing and unauthenticated states.
- Test deep links and app-to-app handoffs.
- Test update prompts with unsaved work.
- Verify DMG checksums.
- Run `pnpm homebrew:check`. After tapping, it also runs `brew audit --cask` for all three casks.
- Test each `brew install --cask` on a clean machine.
- Mark the release as a prerelease while it remains a beta.
