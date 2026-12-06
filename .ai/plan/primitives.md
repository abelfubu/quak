# Quak db — Primitives & Architecture

Keyboard-first PostgreSQL client. Tauri 2 + SolidJS + Rust. Design source: `.ai/design/quak_db_design_system.md` + 9 screen mockups.

## Architecture

```
┌─ SolidJS frontend ────────────────────────────────────────┐
│ commands/registry   single source of truth for actions     │
│ keybinds/engine     pure modal dispatch (modes, scopes,    │
│                     chords). Feeds palette, cheat sheet,   │
│                     status bar hints from the same data    │
│ stores/             connections, workspace tabs, grid      │
│                     (rows + pending edits), settings       │
│ components/         app shell, data grid, monaco wrapper,  │
│                     modal, status bar, inspector           │
└────────────── invoke (serde JSON) ────────────────────────┘
┌─ Rust backend (Tauri commands) ───────────────────────────┐
│ db/mod.rs           DatabaseDriver trait + domain types    │
│ db/postgres.rs      sqlx PgPool implementation             │
│ state               HashMap<ConnectionId, driver>          │
└────────────────────────────────────────────────────────────┘
```

Key decisions:

- **Native driver (sqlx) behind a `DatabaseDriver` trait — not psql CLI.**
  psql-per-query loses type fidelity, persistent connections, cancellation,
  and transaction batching. The trait is the multi-DB abstraction: MySQL /
  SQLite later = new impl, zero frontend changes. All values cross the bridge
  as `serde_json::Value` + column type names (`int4`, `jsonb`, `timestamptz`).
- **One command registry drives everything.** A command = `{ id, title,
  group, keys, scope, modes, run }`. The command palette, cheat sheet modal,
  keybind dispatch, and status-bar hints are all views over the registry.
  Remapping = editing the binding, every view updates.
- **Keybind engine is pure and modal.** Vim modes (`normal | insert |
  visual`) × scopes (`global | grid | editor | list | modal | …`). Chords
  (`yy`, `gg`, `yj`…) with a 400 ms timeout (per mockup). Insert mode only
  accepts bindings explicitly marked for it (Esc, Cmd+K, Cmd+Enter); text
  inputs swallow plain keys. Monaco gets its own vim via `monaco-vim`; the
  engine yields to it except global modifier chords.
- **Pending edits live in the frontend store** as `{ pk, column, prev,
  next }[]`; Rust receives them as one `apply_edits` call wrapped in
  BEGIN/COMMIT (rollback on error) — matches pending_edits_review mockup.

## Primitive inventory

### Foundation (build first)
| Primitive | Where | Status |
|---|---|---|
| Design tokens (colors/typography/spacing/radii/motion, dark+light) | `src/styles/tokens.css` | ✅ |
| Base CSS (reset, scrollbars, focus rings, tabular-nums) | `src/styles/base.css` | ✅ |
| Keybind engine (parse, chords, modes, scopes) | `src/lib/keybinds/engine.ts` | ✅ |
| Keybind Solid integration (mode, scope, pending chord) | `src/lib/keybinds/manager.tsx` | ✅ |
| Command registry (palette/cheat-sheet/hints source) | `src/lib/commands/registry.ts` | ✅ |
| Driver trait + domain types | `src-tauri/src/db/mod.rs` | ✅ |
| Postgres driver (query, introspection, explain, apply_edits) | `src-tauri/src/db/postgres.rs` | ✅ |

### UI primitives (next)
- ✅ **App shell** — `src/components/shell/`: activity rail, resizable sidebar (SplitPane), editor tabs, inspector slot, 28px status bar; `src/stores/workspace.tsx` (tabs/panels state)
- ✅ **Status bar** — mode pill, pending chord, connection indicator, kbd hints
- ✅ **Data grid** — active-cell cursor, h/j/k/l + arrows + gg/G, SQL filter, row/JSON copy, row inspector (250-row reads; virtualization and edits next)
- **Modal/overlay** — backdrop, Esc, focus trap → command palette + cheat sheet
- **Monaco wrapper** — lazy-loaded, SQL language, `monaco-vim`, theme from tokens, engine yields while focused
- **Toast/feedback** — "Copied row as JSON", "3 edits committed"

### Feature slices (build order)
1. ✅ Connection manager — dialog (test/save&connect), `src/stores/connections.tsx`, `MainContent` connection sections w/ public-schema table list, `Cmd+N`
2. App shell + schema/table explorer sidebar
3. ✅ Active table workspace (grid + WHERE filter + row preview)
4. Pending edits review + commit/discard
5. SQL query editor (Monaco) + results grid + saved queries
6. EXPLAIN ANALYZE view (plan tree + raw JSON + node inspector)
7. Table schema inspector (columns/indexes/constraints/DDL)
8. Command palette + cheat sheet (thin views over registry)
9. Settings (vim toggles, theme, grid defaults, keybind remap)

## Keybind map (from mockups — encoded in `commands/registry.ts` groups)

- Navigation: `hjkl`/arrows move, `gg`/`G` first/last, `Tab` cycle pane, `1-4` sections
- Grid editing: `i`/`Enter` edit cell, `Esc` normal, `v` visual, `x` discard edit
- Copy chords: `yy` TSV, `yj` JSON, `yp` plan, `ys` SQL, `yd` DDL
- Query: `Cmd+Enter`/`Enter` run, `=` format, `e` explain, `/` focus filter, `p` toggle preview/inspector
- Connections: `n` new, `t` test, `Enter` connect
- Global: `Cmd+K` palette, `?` cheat sheet, `s`/`r` save/reset (settings)

## Persistence

- Saved connections: JSON in app data dir (passwords → OS keychain, later)
- Settings/keymap overrides: JSON, loaded into registry at startup
