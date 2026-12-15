# quak CLI

Use the headless database CLI or open the installed Quak macOS apps.

```bash
quak db connections list
quak db tables -c local
quak db query -c local "SELECT 1"
quak db open                 # Requires a macOS graphical session
quak gh
quak gh nomoapp/nomo-server-app#11481
quak review nomoapp/nomo-server-app#11481
quak review agent task-id
```

Database commands delegate to the existing `quakdb` Rust binary and work without a graphical interface. The formula installs both `quak` and `quakdb` for compatibility with existing skills and agents. GUI apps are installed separately through Homebrew casks. `quak gh` and `quak review` require the GitHub CLI and `gh auth login`.

Development:

```bash
pnpm --filter @quak/cli dev -- db connections list
pnpm --filter @quak/cli build
node apps/cli/dist/main.js review owner/repo#123
```
