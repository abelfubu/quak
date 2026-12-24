# quak suite

<img src="packages/ui/assets/quak-wordmark.svg" alt="quak" width="260" />

Keyboard-first desktop applications with shared SolidJS primitives.

## Workspace

- `apps/db` — quak db, the PostgreSQL client and Tauri shell.
- `apps/gh` — quak gh, the GitHub pull-request inbox and Tauri shell.
- `apps/review` — quak review, the GitHub and agent review application.
- `apps/cli` — the `quak` terminal launcher for all desktop apps.
- `packages/ui` — shared accessible UI components.
- `packages/keybinds` — pure key parsing and modal dispatch engine.

## Commands

```bash
npx pnpm@12.29.0 install
npx pnpm@12.29.0 dev
npx pnpm@12.29.0 test
npx pnpm@12.29.0 typecheck
npx pnpm@12.29.0 build
```

Run the desktop apps through Tauri:

```bash
npx pnpm@12.29.0 tauri dev
npx pnpm@12.29.0 gh dev
```

Build and launch the desktop apps:

```bash
npx pnpm@12.29.0 tauri build
npx pnpm@12.29.0 gh build
open -a "quak db"
open -a "quak gh"
```

See [apps/db/README.md](apps/db/README.md) for database configuration, CLI, and application shortcuts.
See [apps/gh/README.md](apps/gh/README.md) for GitHub inbox configuration and shortcuts.
See [apps/review/README.md](apps/review/README.md) for review providers, comments, threads, and shortcuts.

See [apps/cli/README.md](apps/cli/README.md) for the terminal launcher.

## Agent skills

- [skills/quakdb](skills/quakdb/SKILL.md) — configured PostgreSQL inspection, queries, and GUI handoff.
- [skills/quakgh](skills/quakgh/SKILL.md) — GitHub PR inspection, native inbox selection, review handoff, and mutation safety.
- [skills/quakreview](skills/quakreview/SKILL.md) — GitHub reviews, local agent artifacts, and returned feedback.

`quakdb integration` remains available for the database CLI. The unified installer supports all three skills and never overwrites an unmanaged skill:

```bash
quak review skill --harness pi
quak gh skill --harness claude
quak skills install quakreview --all
quak skills install quakdb --skills-dir /path/to/skills
```

The default harness is Pi. Use `--print` to inspect a skill without writing files and `--remove` to remove managed links.

## Install the beta

```bash
brew tap abelfubu/tap
brew install --cask quak-db quak-gh quak-review
brew install abelfubu/tap/quak
```

The Apple Silicon beta is unsigned. See the distribution guide before opening the apps.

## Distribution

See [docs/distribution.md](docs/distribution.md) for the unsigned macOS beta, Homebrew tap setup, and release checklist.

## Shared appearance

Both apps read and update `~/.config/quak/global.yml`. Appearance changes synchronize on focus and through a two-second reload.

```yaml
theme: system # system, light, or dark
colorTheme: github
primaryColor: null
primaryColorLight: '#000000'
primaryColorDark: '#ffffff'
```

`System` follows the OS and selects GitHub Dark or GitHub Light. The `colorTheme` boundary allows more theme families later.
