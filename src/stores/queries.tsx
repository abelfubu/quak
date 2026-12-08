import { createContext, useContext, type JSX } from "solid-js";
import { createStore } from "solid-js/store";
import type { DatabaseEngine } from "../lib/dialect";

export type QueryScope = { kind: "global" } | { kind: "connection"; connectionId: string };

export interface SavedQuery {
  id: string;
  name: string;
  sql: string;
  updatedAt: number;
  scope: QueryScope;
  engine: DatabaseEngine;
  durationMs?: number;
}

const STORAGE_KEY = "quak-db.saved-queries.v1";

function loadSaved(): SavedQuery[] {
  try {
    const value = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "[]");
    if (!Array.isArray(value)) return [];
    return value.filter((query) => query && typeof query.id === "string" && typeof query.name === "string" && typeof query.sql === "string")
      .map((query): SavedQuery => ({
        ...query,
        scope: query.scope?.kind === "connection" && typeof query.scope.connectionId === "string"
          ? { kind: "connection", connectionId: query.scope.connectionId }
          : { kind: "global" },
        engine: ["postgres", "mysql", "sqlite"].includes(query.engine) ? query.engine : "postgres",
      }));
  } catch {
    return [];
  }
}

function createQueriesStore() {
  const [saved, setSaved] = createStore<SavedQuery[]>(loadSaved());

  function persist() {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(saved));
  }

  function save(name: string, sql: string, id?: string, scope?: QueryScope, engine: DatabaseEngine = "postgres"): SavedQuery {
    const normalized = `${name.trim().replace(/\.sql$/i, "") || "query"}.sql`;
    const byId = id ? saved.find((query) => query.id === id) : undefined;
    const effectiveScope = scope ?? byId?.scope ?? { kind: "global" };
    const existing = byId ?? saved.find((query) =>
      query.name === normalized && JSON.stringify(query.scope) === JSON.stringify(effectiveScope),
    );
    const query: SavedQuery = {
      id: existing?.id ?? crypto.randomUUID(),
      name: normalized,
      sql,
      updatedAt: Date.now(),
      scope: existing?.scope ?? effectiveScope,
      engine: existing?.engine ?? engine,
      durationMs: existing?.durationMs,
    };
    if (existing) setSaved((item) => item.id === existing.id, query);
    else setSaved(saved.length, query);
    persist();
    return query;
  }

  function recordRun(id: string | undefined, durationMs: number) {
    if (!id) return;
    const query = saved.find((item) => item.id === id);
    if (!query) return;
    setSaved((item) => item.id === id, "durationMs", durationMs);
    persist();
  }

  function rename(id: string, name: string) {
    const normalized = `${name.trim().replace(/\.sql$/i, "")}.sql`;
    if (normalized === ".sql") return;
    setSaved((query) => query.id === id, "name", normalized);
    setSaved((query) => query.id === id, "updatedAt", Date.now());
    persist();
  }

  function setScope(id: string, scope: QueryScope) {
    setSaved((query) => query.id === id, (query) => ({ ...query, scope, updatedAt: Date.now() }));
    persist();
  }

  function remove(id: string) {
    setSaved((items) => items.filter((item) => item.id !== id));
    persist();
  }

  return { saved, save, rename, setScope, recordRun, remove };
}

export type QueriesStore = ReturnType<typeof createQueriesStore>;
const QueriesContext = createContext<QueriesStore>();

export function QueriesProvider(props: { children: JSX.Element }) {
  const store = createQueriesStore();
  return <QueriesContext.Provider value={store}>{props.children}</QueriesContext.Provider>;
}

export function useQueries(): QueriesStore {
  const store = useContext(QueriesContext);
  if (!store) throw new Error("useQueries must be used inside QueriesProvider");
  return store;
}
