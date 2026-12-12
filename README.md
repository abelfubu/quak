# quak suite

<img src="packages/ui/assets/quak-wordmark.svg" alt="quak" width="260" />

Keyboard-first desktop applications with shared SolidJS primitives.

## Workspace

- `apps/db` — quak db, the PostgreSQL client and Tauri shell.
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

Run the desktop app through Tauri:

```bash
npx pnpm@12.29.0 tauri dev
```

See [apps/db/README.md](apps/db/README.md) for database configuration, CLI, and application shortcuts.
