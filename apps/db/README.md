# quak-db

A keyboard-first desktop database client built with **Tauri 2**, **SolidJS**, **Monaco**, and **Vim keybindings**.

PostgreSQL is supported. MySQL and SQLite have dialect-aware frontend support, but their backend drivers are not implemented yet.

## Features

- PostgreSQL connections with configurable SSL and read-only metadata.
- YAML connection configuration with environment-variable expansion.
- Table explorer, filtering, virtualized data grids, and row previews.
- Monaco SQL editor with Vim modes and schema-aware completions.
- Correct quoting for mixed-case PostgreSQL identifiers.
- Connection-scoped or global saved queries and persistent query history.
- Persistent UI-created connections with configurable plaintext or environment passwords.
- Typed pending cell edits and row deletions with SQL review and atomic apply.
- `EXPLAIN ANALYZE` plans with rollback protection for write statements.
- Schema inspector for columns, indexes, constraints, and DDL.
- Command palette, configurable shortcuts, and keyboard reference.
- System, dark, and light themes. System is the default and follows live OS appearance changes.
- Persistent primary color, grid, and Vim preferences.
- Reusable UI primitives and a driver-based backend architecture.

## Requirements

- Node.js 22 or later.
- A stable Rust toolchain.
- The [Tauri system prerequisites](https://v2.tauri.app/start/prerequisites/) for your platform.
- PostgreSQL for database use and live integration tests.

## Development

```bash
npx pnpm@12.29.0 install
npx pnpm@12.29.0 tauri dev
```

Create a production frontend build:

```bash
npx pnpm@12.29.0 build
```

Create a desktop bundle:

```bash
npx pnpm@12.29.0 tauri build
```

## Connection configuration

The desktop app and CLI share the suite store:

- macOS and Linux: `~/.config/quak/db.yml`
- Shared preferences: `global.yml` beside `db.yml`
- Review app: `review.yml` beside `db.yml`

`QUAK_CONFIG_DIR` overrides the suite directory.

Shared `global.yml` appearance:

```yaml
theme: system # system, light, or dark
colorTheme: github
primaryColor: null
primaryColorLight: '#000000'
primaryColorDark: '#ffffff'
```

quak db and quak gh reload these settings on focus and every two seconds. System appearance switches between GitHub Dark and GitHub Light with the OS.

Example `db.yml`:

```yaml
version: 1
connections:
  - id: local
    name: Local PostgreSQL
    host: localhost
    port: 5432
    database: postgres
    username: postgres
    password: ${POSTGRES_PASSWORD}
    ssl_mode: disable
    read_only: false
    env_tag: local
```

Required keys: `id`, `name`, `host`, `database`, and `username`.

Optional keys:

| Key | Default | Notes |
| --- | --- | --- |
| `port` | `5432` | MySQL defaults to `3306`. |
| `password` | Empty | Plaintext is supported; `${ENV_VAR}` is also available. |
| `ssl_mode` | `prefer` | `disable`, `allow`, `prefer`, `require`, or `verify-full`. |
| `read_only` | `false` | Recorded as connection metadata. Enforce permissions in PostgreSQL too. |
| `env_tag` | Unset | Display label such as `local` or `production`. |
| `engine` | `postgres` | Only the PostgreSQL backend is currently available. |

Use `${ENV_VAR}` in string fields. Missing variables and invalid YAML produce a visible configuration error.

Connections created in the UI and connections edited in YAML use the same `db.yml`. Writes are atomic and use mode `0600`. Literal passwords are stored only when provided; environment placeholders such as `${POSTGRES_PASSWORD}` remain unexpanded on disk.

Only the current YAML files are read. Old `quak-db` files and legacy UI preferences are not imported. Existing old files remain untouched as backups. Schema and column metadata use a separate non-secret UI cache.

## Agent and shell CLI

`quakdb` uses the same YAML configuration and Rust database drivers as the desktop app. It does not require Tauri, a browser, or a daemon.

Build or install it:

```bash
cargo build --manifest-path apps/db/src-tauri/Cargo.toml --bin quakdb
cargo install --path apps/db/src-tauri --bin quakdb
```

Run one SQL statement:

```bash
quakdb -c local -q 'SELECT * FROM "orderItems" LIMIT 20'
quakdb query -c local --file report.sql --format json
printf 'SELECT 1' | quakdb query -c local
```

Inspect configuration and schemas:

```bash
quakdb connections list
quakdb tables -c local
quakdb schema -c local --table orderItems
```

Connection IDs come from the shared `db.yml`. `QUAKDB_CONNECTION` can supply the default connection ID. Connections list output never includes passwords.

### CLI output and safety

- JSON is the default for pipes and agents; tables are the default in an interactive terminal.
- Formats: `--format json`, `jsonl`, `csv`, or `table`. JSONL records use `{columns, values}` so duplicate column names do not lose data.
- `--limit` defaults to 1000 rows.
- `--timeout` defaults to 10000 ms; zero disables it.
- `--lock-timeout` controls PostgreSQL lock waits; zero disables it.
- PostgreSQL uses a real **read-only transaction** by default.
- Writes require the explicit `--allow-write` flag.
- SQL input is one statement per invocation.
- Query data goes to stdout; diagnostics go to stderr.

Exit codes: `0` success, `2` usage or output error, `3` configuration error, `4` connection or unsupported driver, `5` query error, and `6` timeout.

The CLI reads the same suite store as the desktop app, including UI-created connections and environment placeholders.

### Agent skill integration

Install the bundled `quakdb` skill so coding agents discover how to use the CLI safely:

```bash
# Interactive Pi, Claude Code, and Codex picker
quakdb integration

# Explicit and automation-friendly forms
quakdb integration --harness pi
quakdb integration --harness claude --harness codex
quakdb integration --all
quakdb integration --skills-dir /path/to/skills

# Inspect or preview without changing files
quakdb integration --list --format json
quakdb integration --all --dry-run

# Remove managed symlinks; keep the canonical skill
quakdb integration --all --remove

# Print the skill without installing it
quakdb skill
```

Pi discovers the managed link at `~/.pi/agent/skills/quakdb`. Installation writes the canonical skill under `~/.local/share/quak-db/skills/quakdb` and never overwrites an unmanaged directory or symlink. Repeated installation is safe.

## Agent-to-GUI deep links

Open a client-side connection or saved query without executing SQL:

```bash
# Local agent on macOS
open 'quak://db/open?connection=local&query=SAVED_QUERY_ID'

# Remote agent through a paired Rex client
rex -C macbook open 'quak://db/open?connection=staging&query=SAVED_QUERY_ID'
```

Use `quak://db/open?connection=local` to open only the table explorer. Focus a saved query in the SQL sidebar and press **yl** to copy its complete deep link. Connection-only and saved-query links work during cold start and while the app is running. Cross-connection query links are rejected. URLs never accept SQL text, passwords, or execution flags.

On macOS, native deep links require the bundled application to be installed in `/Applications`; the development web server uses the same route through browser tests. For remote-only databases, establish a Rex port forward first and use a client-side connection for the forwarded endpoint.

## Essential shortcuts

Use `?` in normal mode for the complete, current shortcut list. Shortcuts are configurable under **Settings → Vim & Keybindings**.

| Shortcut | Action |
| --- | --- |
| `Cmd+P` | Open command palette. |
| `Cmd+,` | Open settings. |
| `Cmd+T` | Open a SQL editor. |
| `Cmd+B` | Toggle explorer. |
| `Ctrl+H` / `Ctrl+L` | Focus the contextual sidebar or return to the active tab's main view. |
| `Cmd+Shift+B` | Focus saved queries in SQL editors; focus the explorer in table views. |
| `Cmd+1` / `Cmd+2` / `Cmd+3` | Focus editor, results, or inspector. |
| `Shift+H` / `Shift+L` | Previous or next tab. |
| `Cmd+W` | Close the current tab. |
| `Cmd+Enter` | Run the query or selected SQL. |
| `Cmd+S` | Save or update the current query. |
| `Cmd+F` | Format SQL without replacing Vim's `=` motion. |
| `Cmd+E` | Explain the query with execution analysis. |
| `Cmd+K` | Open schema completions in Monaco. |
| `j` / `k` | Navigate results, saved queries, schema, and previews. |
| `h` / `l` | Navigate grid columns. |
| `i` | Edit the selected table cell. |
| `a` | Add an editable draft row. |
| `Shift+A` | Duplicate the selected row without keys, defaults, or generated values. |
| `dd` | Stage deletion of the selected table row; discard a selected draft. |
| `c` | Review pending cell edits, row insertions, and row deletions. |
| `Shift+D` | Show table DDL; row deletion uses `dd`. |
| `p` | Toggle the row preview. |
| `m` | Move the selected saved query between this connection and global. |
| `yc` | Copy the current cell. |
| `yr` / `yy` | Copy the current row. |
| `ya` / `yj` | Copy all rows or copy them as JSON. |
| `yt` | Choose a language and copy a type inferred from the row. |
| `/` | Focus the active filter. |
| `s` | Open the table schema inspector. |

## Editing and query safety

Table edits, row insertions, and row deletions remain local until you review and apply them. `a` stages a new row; `Shift+A` duplicates the active row without primary keys, database defaults, or generated columns. Draft rows stay editable in the grid. `dd` stages a deletion or discards a selected draft; it never deletes immediately. The backend uses original primary-key values for updates and deletes, preserves PostgreSQL value types, requires exactly one affected row per update/delete, uses `INSERT … RETURNING *` for new rows, and applies all changes in one transaction.

`EXPLAIN ANALYZE` runs write statements inside a transaction that is rolled back. Read-only intent is not a substitute for database permissions. Use a PostgreSQL role with only the required privileges, especially for production connections.

## Verification

Frontend unit and component tests:

```bash
npm test
```

Browser integration tests with real Monaco and mocked Tauri commands:

```bash
npm run test:e2e:install
npm run test:e2e
```

Rust tests:

```bash
cd apps/db/src-tauri
cargo test
```

Run PostgreSQL integration tests against a disposable local database:

```bash
cd apps/db/src-tauri
QUAK_TEST_DATABASE_URL=postgresql://postgres@localhost:5432/postgres cargo test
```

The integration suite creates and removes its own test tables. Do not use a production database.

## Project structure

```text
src/
  components/       Application features and reusable UI primitives
  lib/              Commands, keybinds, dialects, SQL, and domain helpers
  stores/           Workspace, connection, query, history, and preference state
  styles/           Design tokens and global styles
src-tauri/
  src/config.rs     YAML connection configuration
  src/db/           Driver contract and PostgreSQL implementation
  src/lib.rs        Tauri command dispatch
tests/e2e/          Playwright workflows
.ai/design/         Source design specifications
```

## License

MIT
