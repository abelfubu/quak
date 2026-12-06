/**
 * User preferences — vim behavior, theme, and grid defaults.
 *
 * Persisted to localStorage under one versioned key. Loading sanitizes
 * every field so a corrupt or stale payload falls back to defaults.
 * Theme changes are applied to the document immediately via applyTheme.
 */
import {
  createContext,
  useContext,
  type JSX,
} from "solid-js";
import { createStore } from "solid-js/store";
import { applyTheme, type Theme } from "../lib/theme";

export type { Theme };

export interface PreferencesState {
  /** Modal vim navigation in grids, lists, and editors. */
  vimNavigation: boolean;
  /** Esc leaves cell editing without committing. */
  escapeCancels: boolean;
  /** Distance-from-cursor row numbers for count motions (5j). */
  relativeRows: boolean;
  theme: Theme;
  /** Row cap applied when previewing tables. */
  rowLimit: number;
}

export const PREFERENCES_STORAGE_KEY = "quak-db.preferences.v1";

/** Row-limit choices offered in Settings → Query & Grid. */
export const ROW_LIMITS = [250, 500, 1000] as const;

const DEFAULTS: PreferencesState = {
  vimNavigation: true,
  escapeCancels: true,
  relativeRows: false,
  theme: "dark",
  rowLimit: 250,
};

function currentDocumentTheme(): Theme {
  return document.documentElement.dataset.theme === "light" ? "light" : "dark";
}

function sanitize(raw: unknown): PreferencesState {
  const source = (raw ?? {}) as Record<string, unknown>;
  const bool = (value: unknown, fallback: boolean) =>
    typeof value === "boolean" ? value : fallback;
  const theme: Theme =
    source.theme === "light" || source.theme === "dark"
      ? source.theme
      : currentDocumentTheme();
  const rowLimit = ROW_LIMITS.includes(source.rowLimit as (typeof ROW_LIMITS)[number])
    ? (source.rowLimit as number)
    : DEFAULTS.rowLimit;
  return {
    vimNavigation: bool(source.vimNavigation, DEFAULTS.vimNavigation),
    escapeCancels: bool(source.escapeCancels, DEFAULTS.escapeCancels),
    relativeRows: bool(source.relativeRows, DEFAULTS.relativeRows),
    theme,
    rowLimit,
  };
}

function load(): PreferencesState {
  try {
    const raw = localStorage.getItem(PREFERENCES_STORAGE_KEY);
    if (raw) return sanitize(JSON.parse(raw));
  } catch {
    // Corrupt JSON or blocked storage — use defaults.
  }
  return sanitize(undefined);
}

function persist(state: PreferencesState): void {
  try {
    localStorage.setItem(PREFERENCES_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Preferences still apply for the session when storage is unavailable.
  }
}

function createPreferencesStore() {
  const [state, setState] = createStore<PreferencesState>(load());
  // Reflect the stored theme on the document from the first render.
  applyTheme(state.theme);

  const update = (patch: Partial<PreferencesState>) => {
    setState(patch);
    persist(state);
    if (patch.theme) applyTheme(patch.theme);
  };

  const reset = () => {
    setState({ ...DEFAULTS });
    persist(state);
    applyTheme(DEFAULTS.theme);
  };

  return { state, update, reset };
}

export type Preferences = ReturnType<typeof createPreferencesStore>;

const PreferencesContext = createContext<Preferences>();

export function PreferencesProvider(props: { children: JSX.Element }) {
  const prefs = createPreferencesStore();
  return (
    <PreferencesContext.Provider value={prefs}>
      {props.children}
    </PreferencesContext.Provider>
  );
}

export function usePreferences(): Preferences {
  const ctx = useContext(PreferencesContext);
  if (!ctx) throw new Error("usePreferences must be used inside PreferencesProvider");
  return ctx;
}
