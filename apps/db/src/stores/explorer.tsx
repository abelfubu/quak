import { createContext, useContext, type JSX } from "solid-js";
import { createStore, produce } from "solid-js/store";
import { invoke } from "@tauri-apps/api/core";
import { type ColumnInfo, type SchemaInfo, type TableInfo } from "./connections";
import { toast } from "../lib/toast";

/**
 * Explorer state: the selected connection + lazily loaded metadata caches.
 * Cache keys:
 *   schemas: connId
 *   tables:  connId:schema
 *   columns: connId:schema:table
 */
interface ExplorerState {
  /** Connection whose tables the sidebar shows (null = connections list). */
  selection: { connId: string | null };
  schemas: Record<string, SchemaInfo[]>;
  tables: Record<string, TableInfo[]>;
  columns: Record<string, ColumnInfo[]>;
  loading: Record<string, boolean>;
}

const schemaKey = (connId: string, schema: string) => `${connId}:${schema}`;
const tableKey = (connId: string, schema: string, table: string) =>
  `${connId}:${schema}:${table}`;

function createExplorerStore() {
  const [state, setState] = createStore<ExplorerState>({
    selection: { connId: null },
    schemas: {},
    tables: {},
    columns: {},
    loading: {},
  });

  async function loadSchemas(connId: string) {
    if (state.schemas[connId] || state.loading[connId]) return;
    setState("loading", connId, true);
    try {
      const schemas = await invoke<SchemaInfo[]>("list_schemas", { id: connId });
      // System schemas last, public first.
      schemas.sort((a, b) => {
        const rank = (n: string) => (n === "public" ? 0 : n.startsWith("pg_") ? 2 : 1);
        return rank(a.name) - rank(b.name) || a.name.localeCompare(b.name);
      });
      setState("schemas", connId, schemas);
    } catch (e) {
      toast.error(`Schemas: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setState("loading", connId, false);
    }
  }

  async function loadTables(connId: string, schema: string) {
    const key = schemaKey(connId, schema);
    if (state.tables[key] || state.loading[key]) return;
    setState("loading", key, true);
    try {
      const tables = await invoke<TableInfo[]>("list_tables", { id: connId, schema });
      setState("tables", key, tables);
    } catch (e) {
      toast.error(`Tables: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setState("loading", key, false);
    }
  }

  async function loadColumns(connId: string, schema: string, table: string) {
    const key = tableKey(connId, schema, table);
    if (state.columns[key] || state.loading[key]) return;
    setState("loading", key, true);
    try {
      const columns = await invoke<ColumnInfo[]>("list_columns", {
        id: connId,
        schema,
        table,
      });
      setState("columns", key, columns);
    } catch (e) {
      toast.error(`Columns: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setState("loading", key, false);
    }
  }

  /** Select a connection (loads its schemas); null = back to connections list. */
  function select(connId: string | null) {
    if (connId === state.selection.connId) return;
    setState("selection", "connId", connId);
    if (connId) void loadSchemas(connId);
  }

  /** Drop all cached metadata of a connection and reload if selected. */
  function refreshConnection(connId: string) {
    setState(
      produce((s) => {
        delete s.schemas[connId];
        delete s.loading[connId];
        for (const key of Object.keys(s.tables)) {
          if (key.startsWith(`${connId}:`)) delete s.tables[key];
        }
        for (const key of Object.keys(s.columns)) {
          if (key.startsWith(`${connId}:`)) delete s.columns[key];
        }
        for (const key of Object.keys(s.loading)) {
          if (key.startsWith(`${connId}:`)) delete s.loading[key];
        }
      }),
    );
    if (state.selection.connId === connId) void loadSchemas(connId);
  }

  /** Drop caches when a connection closes. */
  function forgetConnection(connId: string) {
    setState(
      produce((s) => {
        delete s.schemas[connId];
        if (s.selection.connId === connId) s.selection.connId = null;
        for (const map of [s.tables, s.columns, s.loading]) {
          for (const key of Object.keys(map)) {
            if (key.startsWith(`${connId}:`)) delete map[key];
          }
        }
      }),
    );
  }

  return {
    state,
    select,
    loadSchemas,
    loadTables,
    loadColumns,
    refreshConnection,
    forgetConnection,
  };
}

type ExplorerStore = ReturnType<typeof createExplorerStore>;

const ExplorerContext = createContext<ExplorerStore>();

export function ExplorerProvider(props: { children: JSX.Element }) {
  return (
    <ExplorerContext.Provider value={createExplorerStore()}>
      {props.children}
    </ExplorerContext.Provider>
  );
}

export function useExplorer(): ExplorerStore {
  const ctx = useContext(ExplorerContext);
  if (!ctx) throw new Error("useExplorer outside ExplorerProvider");
  return ctx;
}
