import { createContext, createEffect, useContext, type JSX } from "solid-js";
import { createStore } from "solid-js/store";

const STORAGE_KEY = "quak.history.v1";
const MAX_ENTRIES = 100;

export interface QueryHistoryEntry {
  id: string;
  connId: string;
  sql: string;
  kind: "query" | "explain";
  durationMs?: number;
  rowCount?: number;
  error?: string;
  executedAt: number;
}

type HistoryInput = Omit<QueryHistoryEntry, "id" | "executedAt">;

interface HistoryState {
  entries: QueryHistoryEntry[];
}

function load(): QueryHistoryEntry[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "[]");
    return Array.isArray(parsed)
      ? parsed.filter((entry) => entry && typeof entry.id === "string" && typeof entry.sql === "string" && typeof entry.connId === "string")
      : [];
  } catch {
    return [];
  }
}

function createHistoryStore() {
  const [state, setState] = createStore<HistoryState>({ entries: load() });
  createEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state.entries));
    } catch {
      // Storage denial must not prevent query execution.
    }
  });
  return {
    state,
    forConnection(connId: string) {
      return state.entries.filter((entry) => entry.connId === connId);
    },
    record(input: HistoryInput) {
      const entry: QueryHistoryEntry = { ...input, id: crypto.randomUUID(), executedAt: Date.now() };
      setState("entries", (entries) => {
        let connectionEntries = 0;
        return [entry, ...entries].filter((item) => {
          if (item.connId !== entry.connId) return true;
          connectionEntries += 1;
          return connectionEntries <= MAX_ENTRIES;
        });
      });
      return entry;
    },
    remove(id: string) {
      setState("entries", (entries) => entries.filter((entry) => entry.id !== id));
    },
    clear(connId: string) {
      setState("entries", (entries) => entries.filter((entry) => entry.connId !== connId));
    },
  };
}

type HistoryStore = ReturnType<typeof createHistoryStore>;
const HistoryContext = createContext<HistoryStore>();

export function HistoryProvider(props: { children: JSX.Element }) {
  const store = createHistoryStore();
  return <HistoryContext.Provider value={store}>{props.children}</HistoryContext.Provider>;
}

export function useHistory(): HistoryStore {
  const store = useContext(HistoryContext);
  if (!store) throw new Error("useHistory must be used inside HistoryProvider");
  return store;
}
