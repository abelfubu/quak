# quak gh

Keyboard-first GitHub pull-request inbox for the quak suite. It uses `@quak/ui`, the shared command palette, GitHub CLI authentication, and `~/.config/quak/review.yml`.

## Requirements

- Node.js 22 or later.
- Stable Rust and the Tauri macOS prerequisites.
- Authenticated [GitHub CLI](https://cli.github.com/):

```bash
gh auth login
```

quak gh does not store a GitHub token.

## Run

From the repository root:

```bash
npx pnpm@12.29.0 gh dev
```

## Browser delivery / Rex

Inside Rex, `quak gh` does not open the native app. The CLI starts the loopback browser server (`quak-gh-browser`, a release Rust binary that serves the built SolidJS web root), reads its startup line, and opens the returned URL on the Rex client with `rex open`. Outside Rex, `quak gh` keeps the native macOS app behavior.

Build the development pieces from the repository root:

```bash
pnpm --filter @quak/cli build
pnpm --filter @quak/gh build
cargo build --manifest-path apps/gh/src-tauri/Cargo.toml --release --bin quak-gh-browser
```

Launch inside a Rex terminal:

```bash
node apps/cli/dist/main.js gh
node apps/cli/dist/main.js gh "OWNER/REPO#123"
```

The second form selects the PR through the `repo` and `number` URL parameters. Set `REX_CLIENT` or `QUAK_REX_CLIENT` to target a specific client.

Overrides and security:

- `QUAK_GH_BROWSER_BIN` overrides the server binary. Without it the CLI uses the development release build at `apps/gh/src-tauri/target/release/quak-gh-browser`, then `quak-gh-browser` on `PATH`.
- `QUAK_GH_WEB_ROOT` overrides the served web root. Without it the CLI requires the built `apps/gh/dist` directory.
- GitHub data still comes from the authenticated `gh` CLI on the machine that runs the server. No GitHub token is stored.
- The server binds to `127.0.0.1` only. Every API request needs a per-run random token (URL-safe base64 of 32 random bytes). When a browser sends an `Origin` header, the server requires the exact loopback origin for the bound port.
- The token travels only in the server startup line and the `rex open` argv. It is never printed, logged, or placed in environment variables.
- The server process is detached, so the CLI exits while the server keeps running. Packaged asset distribution for installed binaries and idle cleanup are not included.

Real limitation: the web app keeps the token in page memory only and strips it from the visible URL with `history.replaceState`. Reloading the page loses the token. Launch a fresh session through the CLI instead.

### Missing for a native Rex browser block

Rex has no browser block type yet, so this branch opens the client default browser through `rex open`. A native browser block needs:

- A Rex API or block type that creates, focuses, and closes a modern browser surface at a supplied URL, with client targeting.
- Localhost or port-forward mapping between the Rex client and the server backend and frontend URLs. It must preserve the per-run token auth and satisfy the exact `Origin` checks.
- Lifecycle ownership. Rex must reuse or stop the server when the block closes. Today the server is a detached process with no owner.
- The packaged `quak-gh-browser` binary and SolidJS assets in installed distributions. The current launcher resolves development paths, PATH, or explicit overrides; installed packages do not include these assets yet.
- Deep-link and focus behavior for `quak gh owner/repo#N` that reuses one tab and one server instead of accumulating tabs and servers.
- Modern browser capabilities: ES modules, `SVG`/`foreignObject` for Mermaid, keyboard focus, and a clipboard and external-link policy.

Running terminal-browser in a Rex terminal block is a temporary workaround, not native browser-block integration.

## Configuration

The suite file is `~/.config/quak/review.yml` (`$XDG_CONFIG_HOME/quak/review.yml` is supported). It is created with `Mine` and `Review` sections on first launch. `config.json` is not imported.

Appearance is shared through `~/.config/quak/global.yml`. Settings (`Cmd+,`) exposes **System / Light / Dark** and the **GitHub** theme family. Both suite apps reload global settings on focus and every two seconds.

```yaml
sections:
  - id: mine
    label: Mine
    view: grouped
    queries: [author:@me]
  - id: review
    label: Review
    view: grouped
    queries: [review-requested:@me -author:@me]
  - id: stacked
    label: Stacked PRs
    view: stacked
    queries: [repo:acme/api label:stacked]
```

Views are `grouped`, `flat`, or `stacked`. Stacked mode builds same-repository chains through PR head/base branches. Review queues separate direct requests from team requests.

## Shortcuts

| Key | Action |
| --- | --- |
| `j` / `k` | Next / previous PR, wrapping at the ends |
| `g` / `G` | First / last PR |
| `h` / `l`, `[` / `]` | Previous / next queue |
| `1`–`9` | Select queue |
| `/` | Focus filter |
| `f` | Fold review group or expanded PR stack |
| `r` / `Cmd+R` | Sync GitHub |
| `K` / `o` / `Cmd+P` | Open the shared action/command palette |
| `p` | Toggle preview |
| `Enter` | Open selected PR on GitHub |
| `y` | Copy PR URL |
| `Shift+Y` | Copy an agent review prompt |
| `a` | Confirm approval |
| `m` | Confirm repository-policy merge |
| `Shift+L` | Add labels |
| `Shift+R` | Mark draft ready for review |
| `i` | Assign PR to yourself |
| `?` | Keyboard help |
| `Cmd+,` | Appearance settings |

The filter matches multiple tokens across repository, title, author, number, labels, branches, comments, and reviewers. Queue and fold state persist. GitHub refreshes every 60 seconds; overlapping refreshes coalesce and failed queues preserve their previous rows. Below 160px, a compact queue rail replaces the full interface.

## GitHub accounts

The account selector in the header lists accounts authenticated with `gh auth login`. Selecting another account runs `gh auth switch` and refreshes the current inbox. Authentication tokens remain in the GitHub CLI credential store.

## Open a PR in quak review

Select a PR and press `Shift+V`, use the preview-header action, or choose **Open in quak review** in the command palette. `v` continues to open GH's built-in review dialog; `Shift+R` remains reserved for marking a draft ready.

On macOS, GH launches `com.quak.review` explicitly, avoiding ambiguity with the shared `quak://` URL scheme. If the app is unavailable, GH preserves the selected PR and offers **Use GitHub review** or **Open on GitHub**. It never installs software automatically.

## Deep links and remote handoff

`quak://review/<owner>/<repo>/<number>` selects the matching PR when available. It does not mutate GitHub or bypass confirmation.

```bash
open 'quak://review/owner/repo/123'
rex -C macbook open 'quak://review/owner/repo/123'
```

## Application icon and desktop build

The canonical GH icon is `packages/ui/assets/quak-gh-icon.png`. It uses the suite `q.` mark with a GH badge.

```bash
npx pnpm@12.29.0 gh icon ../../packages/ui/assets/quak-gh-icon.png
npx pnpm@12.29.0 gh build
```

macOS artifacts:

```text
apps/gh/src-tauri/target/release/bundle/macos/quak gh.app
apps/gh/src-tauri/target/release/bundle/dmg/quak gh_0.1.0_aarch64.dmg
```

Install and launch:

```bash
ditto "apps/gh/src-tauri/target/release/bundle/macos/quak gh.app" "/Applications/quak gh.app"
open -a "quak gh"
```

Signing and notarization are not configured for public distribution.

## Verification

```bash
npx pnpm@12.29.0 --filter @quak/gh typecheck
npx pnpm@12.29.0 --filter @quak/gh build
npx pnpm@12.29.0 --filter @quak/gh test:e2e
cd apps/gh/src-tauri && cargo test && cargo clippy -- -D warnings
```

Browser tests mock GitHub and never modify real PRs. Real mutations require confirmation where destructive and always use the authenticated GitHub CLI. Diffview is intentionally not included.
