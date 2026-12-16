---
name: quakdb
description: Query configured PostgreSQL connections with the quakdb CLI. Use for connection discovery, table and column inspection, SQL execution, structured JSON results, and database errors.
---

# quakdb

Use `quakdb` for configured database access. The CLI shares its configuration and driver behavior with the quak-db desktop app.

## Inspect before querying

1. List connection IDs:

   ```bash
   quakdb connections list --format json
   ```

2. Inspect tables for the requested connection:

   ```bash
   quakdb tables -c CONNECTION_ID --format json
   ```

3. Inspect the target table before constructing unfamiliar SQL:

   ```bash
   quakdb schema -c CONNECTION_ID --table TABLE_NAME --format json
   ```

Use the exact connection ID. Do not substitute another connection when one is unavailable.

## Query

```bash
quakdb -c CONNECTION_ID -q 'SELECT * FROM "orderItems" LIMIT 20' --format json
```

Use `--file PATH` or stdin for SQL stored outside the command line. Execute one statement per invocation.

Preserve the exact case of catalog identifiers. Quote mixed-case PostgreSQL identifiers with double quotes. Do not use SQL keyword detection to decide whether a statement is safe: quakdb already starts a real read-only transaction by default.

## Interpret results

Parse stdout. Diagnostics and errors use stderr. JSON results contain:

- `columns`: names and native PostgreSQL types.
- `rows`: positional arrays matching `columns`.
- `rowCount`: returned row count.
- `durationMs`: execution time.
- `truncated`: whether the row limit cut the result short.

Check `truncated` before claiming a result is complete. Use a focused query or an explicit `--limit` when more rows are needed.

For multiple rows or streaming, use `--format jsonl`. Each line is `{columns, values}` so duplicate column names preserve every value. CSV and human-readable tables are also available.

Exit codes: `0` success, `2` usage/output error, `3` configuration error, `4` connection/unsupported driver, `5` query error, and `6` timeout.

## Writes

Read-only execution is the default. Use `--allow-write` only when the user explicitly requests a database mutation and names the intended connection. State the target and summarize the change before running it. Database permissions remain the final safety boundary.

## Timeouts

The default statement timeout is 10 seconds. Use `--timeout MS` for a different server-side timeout and `--lock-timeout MS` for lock waits. A zero timeout disables that limit only when the user requests it.

## Agent-to-GUI handoff

Use the unified CLI to open a saved query in the native app without executing it:

```sh
quak db open local
```

For a saved query deep link, focus it in the SQL sidebar and press `yl` to copy its complete link. Connection-only links use `quak://db/open?connection=local`. The app opens SQL for review but never runs it automatically. Deep links reject SQL text, passwords, execution flags, and cross-connection query access.

Inside a Rex session, `quak db open CONNECTION` automatically uses `rex open` on the client computer. Set `QUAK_REX_CLIENT=CLIENT` or `REX_CLIENT=CLIENT` when several clients are connected. The connection must exist on the client. Forward the database port first when it is reachable only from the remote host.
