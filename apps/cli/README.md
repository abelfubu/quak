# quak CLI

Launch the installed Quak macOS apps from a terminal.

```bash
quak gh
quak gh nomoapp/nomo-server-app#11481
quak review nomoapp/nomo-server-app#11481
quak review agent task-id
quak db local
```

The GUI apps are installed separately through Homebrew casks. `quak gh` and `quak review` require the GitHub CLI and `gh auth login`.

Development:

```bash
pnpm --filter @quak/cli dev -- gh owner/repo#123
pnpm --filter @quak/cli build
node apps/cli/dist/main.js review owner/repo#123
```
