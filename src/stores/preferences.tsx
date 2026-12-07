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
  /** Custom accent; null uses the selected theme's default. */
  primaryColor: string | null;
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
  primaryColor: null,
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
  const primaryColor = typeof source.primaryColor === "string" && /^#[0-9a-f]{6}$/i.test(source.primaryColor)
    ? source.primaryColor.toLowerCase()
    : DEFAULTS.primaryColor;
  const rowLimit = ROW_LIMITS.includes(source.rowLimit as (typeof ROW_LIMITS)[number])
    ? (source.rowLimit as number)
    : DEFAULTS.rowLimit;
  return {
    vimNavigation: bool(source.vimNavigation, DEFAULTS.vimNavigation),
    escapeCancels: bool(source.escapeCancels, DEFAULTS.escapeCancels),
    relativeRows: bool(source.relativeRows, DEFAULTS.relativeRows),
    theme,
    primaryColor,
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

function applyPrimaryColor(color: string | null): void {
  const style = document.documentElement.style;
  if (!color) {
    for (const token of ["--primary", "--on-primary", "--primary-container", "--inverse-primary"]) {
      style.removeProperty(token);
    }
    return;
  }
  const channels = [1, 3, 5].map((start) => Number.parseInt(color.slice(start, start + 2), 16));
  const luminance = channels.map((channel) => channel / 255).map((channel) =>
    channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4,
  ).reduce((total, channel, index) => total + channel * [0.2126, 0.7152, 0.0722][index], 0);
  const container = `#${channels.map((channel) => Math.round(channel * 0.72).toString(16).padStart(2, "0")).join("")}`;
  style.setProperty("--primary", color);
  style.setProperty("--on-primary", luminance > 0.35 ? "#1a0900" : "#ffffff");
  style.setProperty("--primary-container", container);
  style.setProperty("--inverse-primary", color);
}

function createPreferencesStore() {
  const [state, setState] = createStore<PreferencesState>(load());
  // Reflect the stored theme on the document from the first render.
  applyTheme(state.theme);
  applyPrimaryColor(state.primaryColor);

  const update = (patch: Partial<PreferencesState>) => {
    setState(patch);
    persist(state);
    if (patch.theme) applyTheme(patch.theme);
    if (patch.theme !== undefined || patch.primaryColor !== undefined) applyPrimaryColor(state.primaryColor);
  };

  const reset = () => {
    setState({ ...DEFAULTS });
    persist(state);
    applyTheme(DEFAULTS.theme);
    applyPrimaryColor(DEFAULTS.primaryColor);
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
