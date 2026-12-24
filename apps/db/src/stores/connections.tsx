import { invoke } from "@tauri-apps/api/core";
import { createContext, onMount, useContext, type JSX } from "solid-js";
import { createStore, produce } from "solid-js/store";
import { getDialect, type DatabaseEngine } from "../lib/dialect";
import { schemaFromSnapshot, type ColumnMetadata, type ConnectionSnapshot, type SchemaCompletions } from "../lib/sqlCompletion";

/** Matches ConnectionConfig in src-tauri/src/db/mod.rs. */
export interface ConnectionConfig {
  id: string;
  engine: DatabaseEngine;
  name: string;
  host: string;
  port: number;
  database: string;
  username: string;
  password: string;
  sslMode: "disable" | "allow" | "prefer" | "require" | "verify-full";
  readOnly: boolean;
  envTag?: string;
}

export interface LoadedConnectionConfig {
  path: string;
  connections: ConnectionConfig[];
}

/** Matches SchemaInfo in src-tauri/src/db/mod.rs. */
export interface SchemaInfo {
  name: string;
}

/** Matches ColumnInfo in src-tauri/src/db/mod.rs. */
export interface ColumnInfo {
  name: string;
  dataType: string;
  nullable: boolean;
  default: string | null;
  isPk: boolean;
  isFk: boolean;
  isGenerated?: boolean;
}

/** Matches TableInfo in src-tauri/src/db/mod.rs. */
export interface TableInfo {
  schema: string;
  name: string;
  kind: "table" | "partitioned_table" | "view" | "materialized_view" | "foreign_table";
  columnCount: number;
  rowEstimate: number;
  totalBytes: number;
}

export interface ConnectionState {
  config: ConnectionConfig;
  status: "connecting" | "connected" | "error";
  error?: string;
  latencyMs?: number;
  /** Epoch ms of the last successful connect (uptime display). */
  connectedAt?: number;
  tables?: TableInfo[];
  tablesError?: string;
  /** All persisted connections live in db.yml; custom is a pre-migration state. */
  schemas: string[];
  columns?: SchemaCompletions;
  columnMetadata?: Record<string, Record<string, ColumnMetadata>>;
}

interface StoredSchema {
  id: string;
  schema?: ConnectionSnapshot;
}

function fromFile(config: ConnectionConfig, schema?: ConnectionSnapshot): ConnectionState {
  return {
    config: { ...config, password: config.password ?? "" },
    status: "error",
    tables: schema?.tables ?? [],
    schemas: schema?.schemas ?? [],
    columns: schema ? schemaFromSnapshot(schema, schema.columnMetadata) : undefined,
    columnMetadata: schema?.columnMetadata ?? {},
  };
}

interface ConnectionsState {
  connections: ConnectionState[];
  /** "Connecting…" modal target: config id being connected. */
  busyId: string | null;
  modalOpen: boolean;
  /** Config being edited, or null for a new connection. */
  editing: ConnectionConfig | null;
  configPath: string;
  configError: string | null;
  configLoading: boolean;
  schemas: string[];
  columns?: SchemaCompletions;
}

const newId = () => crypto.randomUUID();
export const SCHEMA_CACHE_KEY = "quak-db.schema-cache.v1";

function loadSchemaCache(): Map<string, ConnectionSnapshot> {
  try {
    const value = JSON.parse(localStorage.getItem(SCHEMA_CACHE_KEY) ?? "[]");
    if (!Array.isArray(value)) return new Map();
    return new Map(value.filter((item): item is StoredSchema =>
      item && typeof item.id === "string" && item.schema && typeof item.schema === "object",
    ).map((item) => [item.id, item.schema!]));
  } catch {
    return new Map();
  }
}

const DEFAULTS: Omit<ConnectionConfig, "id" | "name"> = {
  engine: "postgres",
  host: "localhost",
  port: 5432,
  database: "postgres",
  username: "postgres",
  password: "",
  sslMode: "prefer",
  readOnly: false,
};

function createConnectionsStore() {
  const [state, setState] = createStore<ConnectionsState>({
    connections: [],
    busyId: null,
    modalOpen: false,
    editing: null,
    configPath: "",
    configError: null,
    configLoading: false,
    schemas: [],
  });

  const find = (id: string) => state.connections.find((c) => c.config.id === id);

  async function refreshTables(id: string) {
    try {
      const conn = find(id);
      const dialect = getDialect(conn?.config.engine);
      const schema = conn && dialect.supportsSchemas ? "public" : conn?.config.database;
      const tables = await invoke<TableInfo[]>("list_tables", { id, schema });
      setState(
        produce((s) => {
          const conn = s.connections.find((c) => c.config.id === id);
          if (conn) {
            conn.tables = tables;
            conn.tablesError = undefined;
          }
        }),
      );
      persistSchemaCache();
    } catch (e) {
      setState(
        produce((s) => {
          const conn = s.connections.find((c) => c.config.id === id);
          if (conn) conn.tablesError = String(e);
        }),
      );
    }
  }

  function getCachedColumns(id: string, schema: string, table: string): ColumnInfo[] | undefined {
    const existing = find(id);
    const key = `${schema}.${table}`;
    if (!existing?.columns?.tableColumns[key]) return undefined;
    return Object.entries(existing.columns.tableColumns[key]).map(([, name]) => {
      const metadata = existing.columnMetadata?.[key]?.[name];
      return { name, dataType: "unknown", nullable: true, default: null, isPk: metadata?.isPk ?? false, isFk: metadata?.isFk ?? false };
    });
  }

  async function loadTableColumns(id: string, schema: string, table: string): Promise<ColumnInfo[]> {
    const cached = getCachedColumns(id, schema, table);
    if (cached) return cached;
    const key = `${schema}.${table}`;
    const columns = await invoke<ColumnInfo[]>("list_columns", { id, schema, table });
    const conn = find(id);
    if (conn) {
      const completions = conn.columns ?? { schemas: conn.schemas ?? [], tables: {}, tableColumns: {} };
      const metadata = { ...(conn.columnMetadata ?? {}) };
      metadata[key] = { ...(metadata[key] ?? {}) };
      for (const column of columns) metadata[key][column.name] = { isPk: column.isPk, isFk: column.isFk };
      const updated = {
        ...completions,
        schemas: [...new Set([...completions.schemas, schema])].sort(),
        tableColumns: { ...completions.tableColumns, [key]: columns.map((column) => column.name) },
        tables: { ...completions.tables, [key]: columns.map((column) => ({ name: column.name, isPk: column.isPk, isFk: column.isFk })) },
      };
      setState(produce((state) => {
        const current = state.connections.find((connection) => connection.config.id === id);
        if (current) {
          current.schemas = updated.schemas;
          current.columns = updated;
          current.columnMetadata = metadata;
        }
      }));
      persistSchemaCache();
    }
    return columns;
  }

  async function loadTable(id: string, schema: string, table: string) {
    const tables = [...(find(id)?.tables ?? [])];
    if (!tables.some((item) => item.schema === schema && item.name === table)) {
      tables.push({ schema, name: table, kind: "table", columnCount: 0, rowEstimate: 0, totalBytes: 0 });
    }
    setState(produce((state) => {
      const connection = state.connections.find((item) => item.config.id === id);
      if (connection) connection.tables = tables;
    }));
    await loadTableColumns(id, schema, table);
    persistSchemaCache();
  }

  async function connect(config: ConnectionConfig) {
    setState("busyId", config.id);
    setState(
      produce((s) => {
        const existing = s.connections.find((c) => c.config.id === config.id);
        if (existing) {
          existing.config = config;
          existing.status = "connecting";
          existing.error = undefined;
        } else {
          s.connections.push({ config, status: "connecting", schemas: [] });
        }
      }),
    );
    persistSchemaCache();
    try {
      await invoke("connect", { config });
      setState(
        produce((s) => {
          const conn = s.connections.find((c) => c.config.id === config.id);
          if (conn) {
            conn.status = "connected";
            conn.connectedAt = Date.now();
          }
        }),
      );
      persistSchemaCache();
      void refreshTables(config.id);
    } catch (e) {
      setState(
        produce((s) => {
          const conn = s.connections.find((c) => c.config.id === config.id);
          if (conn) {
            conn.status = "error";
            conn.error = String(e);
          }
        }),
      );
    } finally {
      setState("busyId", null);
    }
  }

  function persistSchemaCache() {
    const snapshots: StoredSchema[] = state.connections.map((connection) => ({
      id: connection.config.id,
      schema: {
        schemas: connection.schemas ?? [],
        tables: connection.tables ?? [],
        tableColumns: connection.columns?.tableColumns ?? {},
        columnMetadata: connection.columnMetadata ?? {},
      },
    }));
    localStorage.setItem(SCHEMA_CACHE_KEY, JSON.stringify(snapshots));
  }

  async function disconnect(id: string) {
    await invoke("disconnect", { id }).catch(() => {});
    setState(
      produce((s) => {
        const conn = s.connections.find((c) => c.config.id === id);
        if (conn) {
          conn.status = "error";
          conn.error = undefined;
          conn.tables = undefined;
          conn.schemas = [];
          conn.columns = undefined;
          conn.columnMetadata = {};
        }
      }),
    );
  }

  async function remove(id: string) {
    await invoke("remove_connection", { id });
    await invoke("disconnect", { id }).catch(() => {});
    setState("connections", (list) => list.filter((c) => c.config.id !== id));
    persistSchemaCache();
  }

  async function save(config: ConnectionConfig) {
    const loaded = await invoke<LoadedConnectionConfig>("save_connection", { config });
    const saved = loaded.connections.find((item) => item.id === config.id) ?? config;
    setState(produce((state) => {
      let connection = state.connections.find((item) => item.config.id === config.id);
      if (!connection) {
        state.connections.push({ config, status: "error", schemas: [] });
        connection = state.connections[state.connections.length - 1];
      }
      connection.config = { ...saved, password: config.password || saved.password || "" };
      connection.error = undefined;
    }));
    setState("configPath", loaded.path);
    persistSchemaCache();
  }

  async function test(config: ConnectionConfig): Promise<number> {
    return invoke<number>("test_connection", { config });
  }

  async function loadConfig() {
    setState("configLoading", true);
    try {
      const cachedSchemas = loadSchemaCache();
      const loaded = await invoke<LoadedConnectionConfig>("load_connection_config");
      const fileConfigs = loaded.connections;
      setState(produce((s) => {
        const previous = s.connections;
        s.connections = fileConfigs.map((config): ConnectionState => {
          const existing = previous.find((conn) => conn.config.id === config.id);
          return existing
            ? {
                ...existing,
                config: {
                  ...config,
                  password: config.password || existing.config.password || "",
                },
              }
            : fromFile(config, cachedSchemas.get(config.id));
        });
        s.configPath = loaded.path;
        s.configError = null;
      }));
      window.dispatchEvent(new Event("quak:suite-settings"));
    } catch (error) {
      setState("configError", error instanceof Error ? error.message : String(error));
    } finally {
      setState("configLoading", false);
    }
  }

  onMount(() => void loadConfig());

  return {
    state,
    defaults: DEFAULTS,
    newId,
    find,
    connect,
    disconnect,
    remove,
    test,
    loadConfig,
    save,
    refreshTables,
    persistSchemaCache,
    getCachedColumns,
    loadTableColumns,
    loadTable,
    openModal(editing: ConnectionConfig | null = null) {
      setState({ modalOpen: true, editing });
    },
    closeModal() {
      setState({ modalOpen: false, editing: null });
    },
  };
}

type ConnectionsStore = ReturnType<typeof createConnectionsStore>;
const ConnectionsContext = createContext<ConnectionsStore>();

export function ConnectionsProvider(props: { children: JSX.Element }) {
  return (
    <ConnectionsContext.Provider value={createConnectionsStore()}>
      {props.children}
    </ConnectionsContext.Provider>
  );
}

export function useConnections(): ConnectionsStore {
  const ctx = useContext(ConnectionsContext);
  if (!ctx) throw new Error("useConnections must be used within ConnectionsProvider");
  return ctx;
}
