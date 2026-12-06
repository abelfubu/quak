import { createContext, useContext, type JSX } from "solid-js";
import { createStore } from "solid-js/store";

export interface SavedQuery {
  id: string;
  name: string;
  sql: string;
  updatedAt: number;
  durationMs?: number;
}

const STORAGE_KEY = "quak-db.saved-queries.v1";

function loadSaved(): SavedQuery[] {
  try {
    const value = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "[]");
    return Array.isArray(value) ? value : [];
  } catch {
    return [];
  }
}

function createQueriesStore() {
  const [saved, setSaved] = createStore<SavedQuery[]>(loadSaved());

  function persist() {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(saved));
  }

  function save(name: string, sql: string, id?: string): SavedQuery {
    const normalized = `${name.trim().replace(/\.sql$/i, "") || "query"}.sql`;
    const existing = saved.find((query) => query.id === id || query.name === normalized);
    const query: SavedQuery = {
      id: existing?.id ?? crypto.randomUUID(),
      name: normalized,
      sql,
      updatedAt: Date.now(),
      durationMs: existing?.durationMs,
    };
    if (existing) {
      setSaved((query) => query.id === existing.id, query);
    } else {
      setSaved(saved.length, query);
    }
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

  function remove(id: string) {
    setSaved((items) => items.filter((item) => item.id !== id));
    persist();
  }

  return { saved, save, rename, recordRun, remove };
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
