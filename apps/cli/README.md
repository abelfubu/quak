# quak CLI

Use the headless database CLI or open the installed Quak macOS apps. GUI apps are installed separately through Homebrew casks. `quak gh` and `quak review` require `gh` and `gh auth login` on the machine that loads GitHub data.

## Database integration

Database commands delegate to the existing `quakdb` Rust binary and work without a graphical interface:

```bash
quak db connections list
quak db tables -c local
quak db query -c local -q "SELECT 1"
quak db query -c local "SELECT 1"  # Positional SQL is accepted too
quak db open local                  # Open the native DB app without running SQL
```

Use `quak db query -c CONNECTION -q SQL`. The wrapper inserts `-q` for positional SQL before forwarding to `quakdb`. The formula installs both `quak` and `quakdb` for compatibility with existing skills and agents.

For the full query contract, use `quakdb --help` and `quakdb skills` (when supported by the installed `quakdb`). The desktop app opens saved queries for review; deep links never execute SQL automatically.

## Agent skill installation

The package bundles `quakdb`, `quakgh`, and `quakreview` skills:

```bash
quak review skill --harness pi
quak gh skill --harness claude
quak skills install quakreview --all
quak skills install quakdb --skills-dir /path/to/skills
```

The default harness is Pi. Skills are installed under `~/.local/share/quak/skills` and linked into the selected harness. Existing unmanaged files are never overwritten. Use `--print` to inspect a skill and `--remove` to remove managed links.

## GitHub integration

```bash
quak gh                              # Open the Quak GH inbox
quak gh owner/repo#123               # Select a PR in Quak GH
quak review gh owner/repo#123        # Open the PR in Quak Review
quak review owner/repo#123           # Backwards-compatible alias
quak review help
```

A PR reference must use `owner/repo#number`. The review app loads the PR through the client's authenticated `gh` CLI; opening a review never submits or mutates it.

## Agent review integration

Create an artifact at `~/.quak/reviews/<review-id>.json` on the machine running Quak Review. See `apps/review/agent-handoff.example.json` for the schema. Then open it:

```bash
quak review agent <review-id> [origin]
# Example:
quak review agent fix-login-2026-12-15 pi
```

The command opens `quak://review/open` with `source=agent`, the review ID, origin, and title. It does not create or transfer the artifact. Each agent must use a unique ID and write the JSON atomically. Feedback is written to `~/.quak/reviews/<review-id>.feedback.json` after the user submits it. Do not claim feedback exists until that file parses successfully.

## Rex client handoff

When `REX_BLOCK`, `REX_SESSION`, `REX_CLIENT`, or `QUAK_REX_CLIENT` is present, GUI launch commands use `rex open` instead of local macOS `open`. This opens the URL on the Rex client computer.

```bash
# Automatic inside a Rex terminal:
quak review gh owner/repo#123
quak review agent fix-login-2026-12-15 pi

# Select a particular client:
QUAK_REX_CLIENT=home-mac quak review gh owner/repo#123
REX_CLIENT=home-mac quak review agent fix-login-2026-12-15 pi

# Equivalent explicit Rex command:
rex -C home-mac open 'quak://review/open?source=github&repo=owner%2Frepo&number=123'
```

Use `rex client ls` to discover client labels or IDs. Set `QUAK_REX_CLIENT` when several clients are connected. Without Rex, the CLI uses explicit macOS bundle IDs and supports macOS only for GUI launching.

For a remote agent, create or transfer the handoff JSON to the client through an established secure channel before running `quak review agent`. `rex open` opens a URL; it does not place a JSON artifact in `~/.quak/reviews` on the client.

## Development

```bash
pnpm --filter @quak/cli dev -- db connections list
pnpm --filter @quak/cli build
node apps/cli/dist/main.js review gh owner/repo#123
```
