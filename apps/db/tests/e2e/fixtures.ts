/**
 * Shared E2E fixtures: a deterministic Tauri IPC mock plus UI helpers.
 *
 * The app talks to the backend exclusively through
 * `window.__TAURI_INTERNALS__.invoke(cmd, args)` (@tauri-apps/api/core).
 * We install that object with page.addInitScript BEFORE any application
 * code runs, so no Tauri runtime or real PostgreSQL is needed.
 *
 * Invoke contracts mirror src-tauri/src/db/mod.rs:
 *   connect/disconnect {config|id}        -> null
 *   test_connection {config}              -> number (ms)
 *   list_schemas {id}                     -> SchemaInfo[]
 *   list_tables {id, schema}              -> TableInfo[]
 *   list_columns {id, schema, table}      -> ColumnInfo[]
 *   run_query {id, sql, limit}            -> QueryResult
 */
import { expect, type Page } from "@playwright/test";
import type { QueryScope } from "../../src/stores/queries";
import type { DatabaseEngine } from "../../src/lib/dialect";

export interface InvokeCall {
  cmd: string;
  args: Record<string, unknown>;
}

export interface SavedQuerySeed {
  id: string;
  name: string;
  sql: string;
  updatedAt: number;
  scope?: QueryScope;
  engine?: DatabaseEngine;
  durationMs?: number;
}

/** Mirrors localStorage key in src/stores/queries.tsx. */
export const SAVED_QUERIES_KEY = "quak-db.saved-queries.v1";

const WIDE_COLUMN_NAMES = [
  "id",
  "customer_full_name",
  "customer_email_address",
  "billing_street_address",
  "billing_city",
  "billing_postal_code",
  "contact_phone_number",
  "account_created_at",
  "account_updated_at",
  "last_successful_login",
  "subscription_tier",
  "lifetime_value_cents",
];

/** Wide enough that the results grid must scroll horizontally. */
const WIDE_ROWS = Array.from({ length: 5 }, (_, row) =>
  WIDE_COLUMN_NAMES.map((name, col) =>
    col === 0 ? row + 1 : `${name}-${row}-${"x".repeat(8)}`,
  ),
);

const FIXTURE = {
  schemas: [{ name: "public" }],
  tables: [
    { schema: "public", name: "users", kind: "table", columnCount: 3, rowEstimate: 3, totalBytes: 8192 },
    { schema: "public", name: "orders", kind: "table", columnCount: 2, rowEstimate: 2, totalBytes: 8192 },
    { schema: "public", name: "wide_table", kind: "table", columnCount: 12, rowEstimate: 5, totalBytes: 16384 },
    { schema: "public", name: "many_users", kind: "table", columnCount: 2, rowEstimate: 60, totalBytes: 16384 },
    { schema: "public", name: "orderItems", kind: "table", columnCount: 2, rowEstimate: 1, totalBytes: 8192 },
  ],
  orderItemsColumns: [
    { name: "orderItemId", dataType: "bigint", nullable: false, default: null, isPk: true, isFk: false },
    { name: "displayName", dataType: "text", nullable: false, default: null, isPk: false, isFk: false },
  ],
  usersColumns: [
    { name: "id", dataType: "integer", nullable: false, default: null, isPk: true, isFk: false },
    { name: "name", dataType: "text", nullable: false, default: null, isPk: false, isFk: false },
    { name: "email", dataType: "text", nullable: true, default: null, isPk: false, isFk: false },
  ],
  usersIndexes: [
    { name: "users_pkey", method: "btree", unique: true, sizeBytes: 16384, definition: "CREATE UNIQUE INDEX users_pkey ON public.users USING btree (id)" },
    { name: "users_email_key", method: "btree", unique: true, sizeBytes: 16384, definition: "CREATE UNIQUE INDEX users_email_key ON public.users USING btree (email)" },
  ],
  usersConstraints: [
    { name: "users_pkey", kind: "primary", definition: "PRIMARY KEY (id)" },
    { name: "users_email_key", kind: "unique", definition: "UNIQUE (email)" },
  ],
  usersDdl: "CREATE TABLE public.users (\n  id integer NOT NULL,\n  name text NOT NULL,\n  email text,\n  CONSTRAINT users_pkey PRIMARY KEY (id),\n  CONSTRAINT users_email_key UNIQUE (email)\n);",
  usersResult: {
    columns: [
      { name: "id", dataType: "integer" },
      { name: "name", dataType: "text" },
      { name: "email", dataType: "text" },
    ],
    rows: [
      [1, "Ada Lovelace", "ada@example.com"],
      [2, "Alan Turing", "alan@example.com"],
      [3, "Grace Hopper", "grace@example.com"],
    ],
    rowCount: 3,
    durationMs: 1.2,
    truncated: false,
  },
  manyResult: {
    columns: [{ name: "id", dataType: "integer" }, { name: "email", dataType: "text" }],
    rows: Array.from({ length: 60 }, (_, index) => [index + 1, `user-${index + 1}@example.com`]),
    rowCount: 60,
    durationMs: 1.8,
    truncated: false,
  },
  jsonResult: {
    columns: [{ name: "id", dataType: "integer" }, { name: "profile", dataType: "jsonb" }],
    rows: [[1, { customerId: 42, preferences: { theme: "dark", notifications: true }, note: "<img src=x>" }]],
    rowCount: 1,
    durationMs: 1.1,
    truncated: false,
  },
  plan: [{
    Plan: {
      "Node Type": "Seq Scan",
      "Relation Name": "users",
      "Startup Cost": 0,
      "Total Cost": 18.5,
      "Plan Rows": 100,
      "Actual Startup Time": 0.02,
      "Actual Total Time": 1.25,
      "Actual Rows": 3,
      "Actual Loops": 1,
      "Filter": "(active = true)",
      "Rows Removed by Filter": 7,
      "Shared Hit Blocks": 4,
      "Shared Read Blocks": 2,
      "Temp Read Blocks": 0,
      "Temp Written Blocks": 0,
    },
    "Planning Time": 0.15,
    "Execution Time": 1.4,
  }],
  wideResult: {
    columns: WIDE_COLUMN_NAMES.map((name) => ({
      name,
      dataType: name === "id" || name === "lifetime_value_cents" ? "integer" : "text",
    })),
    rows: WIDE_ROWS,
    rowCount: WIDE_ROWS.length,
    durationMs: 2.4,
    truncated: false,
  },
};

/**
 * Install the deterministic Tauri backend mock before app load.
 * Optionally seed saved queries into localStorage (seeded only when the
 * key is absent, so deletions survive page.reload()).
 */
export async function installBackendMock(
  page: Page,
  options: { savedQueries?: SavedQuerySeed[]; fileConnections?: Array<Record<string, unknown>>; tables?: typeof FIXTURE.tables; mockOverrides?: (command: string, args: Record<string, unknown>, defaultResult: () => unknown) => { handled: boolean; value?: unknown } } = {},
): Promise<void> {
  await page.addInitScript(
    ({ fixture, savedQueries, storageKey, fileConnections, mockOverrides }) => {
      if (localStorage.getItem(storageKey) === null) {
        localStorage.setItem(storageKey, JSON.stringify(savedQueries));
      }
      const calls: InvokeCall[] = [];
      const engines: Record<string, string> = {};
      const backendKey = "quak-db.e2e.backend.v1";
      const defaultSettings = {
        global: { theme: "system" as "system" | "light" | "dark", colorTheme: "github", primaryColor: null as string | null, primaryColorLight: "#000000", primaryColorDark: "#ffffff", relativeLineNumbers: false, escapeClearsVisual: true },
        db: { rowLimit: 250, vimNavigation: true },
      };
      let backend: { connections: Array<Record<string, unknown>>; settings: typeof defaultSettings };
      try {
        backend = JSON.parse(localStorage.getItem(backendKey) ?? "null") ?? {
          connections: fileConnections,
          settings: defaultSettings,
        };
      } catch {
        backend = { connections: fileConnections, settings: defaultSettings };
      }
      let dbConnections = backend.connections;
      let suiteSettings = backend.settings;
      const persistBackend = () => localStorage.setItem(backendKey, JSON.stringify({
        connections: dbConnections,
        settings: suiteSettings,
      }));
      const w = window as unknown as Record<string, unknown>;
      w.__e2eInvokeCalls = calls;
      w.__QUAK_E2E__ = true;

      const handle = (cmd: string, args: Record<string, unknown>): unknown => {
        switch (cmd) {
          case "load_connection_config":
            return { path: "/home/test/.config/quak/db.yml", connections: dbConnections };
          case "save_connection": {
            const config = { ...(args.config as Record<string, unknown>) };
            const index = dbConnections.findIndex((item) => item.id === config.id);
            if (index >= 0) dbConnections[index] = config;
            else dbConnections.push(config);
            persistBackend();
            return { path: "/home/test/.config/quak/db.yml", connections: dbConnections };
          }
          case "remove_connection":
            dbConnections = dbConnections.filter((item) => item.id !== args.id);
            persistBackend();
            return { path: "/home/test/.config/quak/db.yml", connections: dbConnections };
          case "load_suite_settings":
            return suiteSettings;
          case "save_suite_settings":
            suiteSettings = args.settings as typeof suiteSettings;
            persistBackend();
            return suiteSettings;
          case "connect": {
            const config = args.config as { id: string; engine?: string };
            engines[config.id] = config.engine ?? "postgres";
            return null;
          }
          case "disconnect":
            return null;
          case "test_connection":
            return 1.5;
          case "ping":
            return 1;
          case "list_schemas":
            return engines[args.id as string] === "mysql" ? [{ name: "app" }] : fixture.schemas;
          case "list_tables":
            return engines[args.id as string] === "mysql"
              ? [{ schema: "app", name: "orderItems", kind: "table", columnCount: 2, rowEstimate: 1, totalBytes: 8192 }]
              : fixture.tables;
          case "list_columns":
            return args.table === "users" ? fixture.usersColumns : args.table === "orderItems" ? fixture.orderItemsColumns : [];
          case "list_indexes":
            return args.table === "users" ? fixture.usersIndexes : [];
          case "list_constraints":
            return args.table === "users" ? fixture.usersConstraints : [];
          case "get_ddl":
            return args.table === "users" ? fixture.usersDdl : "";
          case "apply_edits":
            return ((args.edits as unknown[] | undefined) ?? []).length + ((args.deletions as unknown[] | undefined) ?? []).length + ((args.inserts as unknown[] | undefined) ?? []).length;
case "explain":
            if (args.analyze !== true) throw new Error("E2E expected EXPLAIN ANALYZE");
            return fixture.plan;
          case "run_query":
            if (String(args.sql).includes("FAIL")) throw new Error("fixture syntax error");
            if (String(args.sql).includes("json_document")) return fixture.jsonResult;
            if (String(args.sql).includes("wide_table")) return fixture.wideResult;
            if (String(args.sql).includes("many_users")) return fixture.manyResult;
            return fixture.usersResult;
          default:
            throw new Error(`E2E mock: unhandled Tauri command "${cmd}"`);
        }
      };

      w.__TAURI_INTERNALS__ = {
        invoke: (cmd: string, args: Record<string, unknown>) => {
          calls.push({ cmd, args });
          try {
            const override = mockOverrides?.(cmd, args ?? {}, () => handle(cmd, args ?? {}));
            if (override?.handled) return Promise.resolve(override.value);
            return Promise.resolve(handle(cmd, args ?? {}));
          } catch (error) {
            return Promise.reject(error);
          }
        },
        transformCallback: () => 0,
        unregisterCallback: () => undefined,
        convertFileSrc: (path: string) => path,
      };
    },
    {
      fixture: { ...FIXTURE, tables: options.tables ?? FIXTURE.tables },
      savedQueries: options.savedQueries ?? [],
      fileConnections: options.fileConnections ?? [],
      mockOverrides: options.mockOverrides,
      storageKey: SAVED_QUERIES_KEY,
    },
  );
}

/** Test-only suite state; unlike app storage, this deliberately survives reload. */
export async function readBackendState(page: Page): Promise<{
  connections: Array<Record<string, unknown>>;
  settings: {
    global: { theme: string; primaryColor: string | null; primaryColorLight?: string | null; primaryColorDark?: string | null; relativeLineNumbers: boolean; escapeClearsVisual: boolean };
    db: { rowLimit: number; vimNavigation: boolean };
  };
}> {
  return page.evaluate(() => JSON.parse(localStorage.getItem("quak-db.e2e.backend.v1")!));
}

/** Recorded backend calls, optionally filtered by command name. */
export async function invokeCalls(page: Page, cmd?: string): Promise<InvokeCall[]> {
  const calls = await page.evaluate(
    () => (window as unknown as { __e2eInvokeCalls: InvokeCall[] }).__e2eInvokeCalls,
  );
  return cmd ? calls.filter((call) => call.cmd === cmd) : calls;
}

/** Connect through the real ConnectionManager UI against the mock. */
export async function connectViaManager(page: Page): Promise<void> {
  await page.getByLabel("Connection name").fill("fixture-db");
  await page.getByRole("button", { name: "Connect", exact: true }).click();
  // The workspace shell replaces the manager only after a successful connect.
  await expect(page.getByText("Keyboard-first PostgreSQL client")).toBeVisible();
}

/** Full entry path: fresh page -> mocked backend -> connected workspace. */
export async function connectToFixtureDb(page: Page): Promise<void> {
  await page.goto("/");
  await connectViaManager(page);
}

/** Cmd+T opens a query tab; Monaco + monaco-vim mount lazily and self-focus. */
export async function openQueryTab(page: Page): Promise<void> {
  await page.keyboard.press("Meta+T");
  await expect(page.locator(".monaco-editor").first()).toBeVisible();
  // Monaco's real keyboard input (not the hidden IME helper textarea).
  await expect(monacoInput(page)).toBeFocused();
}

/** Monaco's focusable input textarea (aria-hidden IME helper excluded). */
export function monacoInput(page: Page) {
  return page.getByRole("textbox", { name: "Editor content" });
}

export function vimStatus(page: Page) {
  return page.locator(".mode-pill");
}

export async function enterVimInsert(page: Page): Promise<void> {
  await page.keyboard.press("i");
  await expect(vimStatus(page)).toHaveText("INSERT");
}

/** Type SQL in Vim insert mode and run it with Cmd+Enter; returns the grid. */
export async function runSql(page: Page, sql: string) {
  await enterVimInsert(page);
  await page.keyboard.type(sql);
  await page.keyboard.press("Meta+Enter");
  const grid = page.getByRole("grid");
  await expect(grid).toBeVisible();
  return grid;
}
