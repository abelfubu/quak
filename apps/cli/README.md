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

## Create a review from Git

Agents do not need to construct the handoff JSON manually. From the repository being reviewed:

```bash
quak review create --base v0.1.0-beta.5 --head HEAD --id release-beta5-beta6 --open
```

The command collects changed-file metadata and unified patches, writes and validates `~/.quak/reviews/<id>.json`, and optionally opens Quak Review. Positional shorthand also works:

```bash
quak review create v0.1.0-beta.5 release-beta5-beta6 --open
```

Use `--force` to replace an existing artifact, `--title` to set the review title, and `--origin` to identify the agent. Without `--open`, the command prints the artifact path; open it later with `quak review agent <id>`.

## Remote agent handoff

With a secure tunnel already running, the CLI can download and open a remote artifact in one step:

```bash
QUAK_REVIEW_TOKEN="$TOKEN" quak review agent \
  --from-url http://127.0.0.1:50304/review.json \
  --id REVIEW_ID --client pi
```

The simplest flow is the built-in one-shot server on the remote machine:

```bash
quak review serve --host work --id REVIEW_ID
```

It validates the local artifact, binds to loopback, stores a one-time token locally, copies it to the paired Rex host with `rex cp`, and exits after one download or five minutes. On the Home client, run the command printed by the server:

```bash
quak review agent --remote work --remote-port 50304 --id REVIEW_ID --client pi
```

The client reads the token with `rex cp`, starts a Rex forward, downloads and validates the artifact, installs it atomically, opens Quak Review, and closes the forward. No token needs to be copied manually between machines.

With a secure tunnel already running, an explicit token also works:

```bash
QUAK_REVIEW_TOKEN="$TOKEN" quak review agent \
  --from-url http://127.0.0.1:50304/review.json \
  --id REVIEW_ID --client pi
```

`--remote` requires a Rex host and a listening review server on that host. `--path /review.json` changes the server path. Use `--token-file PATH` or `--token-env NAME` for an explicit token source; tokens are never accepted as command arguments. `QUAK_REVIEW_DIR` overrides the installation directory for tests.

After submitting an agent review, return its feedback to the remote agent:

```bash
quak review feedback --id REVIEW_ID --to work
```

The command validates `~/.quak/reviews/REVIEW_ID.feedback.json`, transfers it through the paired Rex connection, and does not open a review on the remote machine. The remote agent reads the returned file. Both commands require the `quak` CLI on their respective machines.

The remote agent can wait without repeatedly reading or pasting files:

```bash
quak review feedback wait --id REVIEW_ID --json --timeout 30m
```

The waiter validates the review ID, event, and comments. It returns one JSON object, or a timeout error. The Home reviewer sends feedback with the command above; `rex cp` writes through a temporary file and rename, so retries are safe.

## Token-efficient review handoff

Send the handoff command, not the diff. Keep the full artifact in `~/.quak/reviews` and inspect it on demand:

```bash
quak review summary --id REVIEW_ID
quak review files --id REVIEW_ID
quak review diff --id REVIEW_ID --file src/example.ts
```

`summary` returns file counts and additions/deletions. `files` lists paths without patches. `diff` requires one exact file and returns only that patch. The one-shot server also removes JSON whitespace during transfer. These commands never print the complete review by default.

The CLI validates IDs and artifacts, limits downloads to 20 MiB, rejects insecure remote HTTP URLs and redirects, and uses protected token storage.

## GitHub integration

Installed `quak gh` examples:

```bash
quak gh                              # Open the Quak GH inbox
quak gh owner/repo#123               # Select a PR in Quak GH
quak review gh owner/repo#123        # Open the PR in Quak Review
quak review owner/repo#123           # Backwards-compatible alias
quak review help
```

Delivery depends on the environment. Inside Rex, `quak gh` starts the loopback browser server (`quak-gh-browser`) and opens its URL on the Rex client with `rex open`; it does not open the native app. Outside Rex, `quak gh` keeps the native macOS app behavior. See [apps/gh/README.md](../gh/README.md) for build commands, overrides, and security details.

From this worktree, launch the Rex browser delivery with Node after building the CLI:

```bash
node apps/cli/dist/main.js gh
node apps/cli/dist/main.js gh "OWNER/REPO#123"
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
