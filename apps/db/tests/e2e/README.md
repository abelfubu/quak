# E2E tests (Playwright)

Focused end-to-end layer for the quak-db frontend. Runs **real Chromium**
against the Vite dev server (`npm run dev`, port 1420) — no DOM emulation.

```sh
npx playwright install chromium   # once
npm run test:e2e
```

## How it works

The app reaches the backend only through Tauri IPC
(`window.__TAURI_INTERNALS__.invoke`). `fixtures.ts` installs a
deterministic mock of that boundary with `page.addInitScript` **before**
any application code runs, seeded with a connected PostgreSQL connection
(`public.users`, `public.wide_table`) and fixed query results. Every call
is recorded on `window.__e2eInvokeCalls` so tests can assert exact
`run_query` / `list_columns` contracts. Saved queries are seeded through
the real localStorage key `quak-db.saved-queries.v1`.

## What Playwright proves here

- **Cmd+T** opens a query tab with the **real Monaco editor**, and the
  **real monaco-vim** mode machine enters/leaves insert mode (`-- INSERT --`
  status, typing only works in insert).
- Typing SQL + **Cmd+Enter** invokes `run_query` with the exact editor text
  and renders the returned rows in the results grid.
- **First connection** creation focuses the table tree after metadata loads;
  **/** then focuses and applies the table filter.
- **Focus routing** with real DOM focus: results take focus after a run,
  Escape and **Cmd+1** return to the Monaco textarea, **Cmd+2** returns to
  the grid, **Cmd+3** reveals and focuses the inspector. **p** opens and
  focuses row detail; Escape returns to the editor.
- **h/l grid navigation** in the real scrolled grid returns fully to the
  first data column (`scrollLeft === 0`, cell not hidden under the sticky
  row-number column). **g/G vertical navigation** also returns the first
  row below the sticky header (`scrollTop === 0`).
- **Saved queries**: first save asks for a name; `j/k` navigate, `c` renames
  the query and its open tab, and `d` deletes with confirmation. The full
  keyboard path starts with `Cmd+Shift+B`; deletion persists across reload.
- **Cmd+K** opens Monaco completion inside the editor, fed by live
  `list_columns` mock data. **Cmd+P** opens the command palette everywhere.
- **Command palette**: Tab changes scope, search + Enter open a table,
  themes persist across reloads, and Escape restores editor focus.
- **EXPLAIN plans**: **Cmd+E** calls the `explain` backend, switches between
  tree and raw JSON, selects operators, and updates the node inspector.

## What stays covered elsewhere

- **Rust tests** (`src-tauri`): real PostgreSQL behavior — connection
  handling, query execution, type mapping, `apply_edits` SQL generation.
  The mock replaces all of this; E2E never touches a database.
- **Vitest** (`npm test`): pure TS units (keybind engine, sql helpers,
  completion parsing) and jsdom component tests.
- **Not covered anywhere yet**: the real Tauri webview shell (native
  window, menus, IPC serialization) — this layer runs in plain Chromium.

## Conventions

- Spec files use the `*.e2e.ts` suffix so Vitest's `*.test.*` glob never
  picks them up.
- One worker: focus/keyboard tests need an exclusive focused window.
- No fixed sleeps — assertions use Playwright's auto-retrying
  role/state locators (`toBeFocused`, `toBeVisible`, `expect.poll`).
- Traces and screenshots are captured on failure only.
