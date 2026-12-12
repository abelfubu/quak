/**
 * User preferences — vim behavior, theme, and grid defaults.
 *
 * Persisted to shared suite YAML. No legacy localStorage preferences are read.
 * Theme changes are applied to the document immediately via applyTheme.
 */
import {
  createContext,
  onCleanup,
  onMount,
  useContext,
  type JSX,
} from "solid-js";
import { createStore } from "solid-js/store";
import { invoke } from "@tauri-apps/api/core";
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

/** Row-limit choices offered in Settings → Query & Grid. */
export const ROW_LIMITS = [100, 250, 500, 1000] as const;

const DEFAULTS: PreferencesState = {
  vimNavigation: true,
  escapeCancels: true,
  relativeRows: false,
  theme: "system",
  primaryColor: null,
  rowLimit: 250,
};

function sanitize(raw: unknown): PreferencesState {
  const source = (raw ?? {}) as Record<string, unknown>;
  const bool = (value: unknown, fallback: boolean) =>
    typeof value === "boolean" ? value : fallback;
  const theme: Theme =
    source.theme === "light" || source.theme === "dark" || source.theme === "system"
      ? source.theme
      : DEFAULTS.theme;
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

interface SuiteSettings {
  global: {
    theme: Theme;
    primaryColor: string | null;
    relativeLineNumbers: boolean;
    escapeClearsVisual: boolean;
  };
  db: { rowLimit: number; vimNavigation: boolean };
}

function toSuiteSettings(state: PreferencesState): SuiteSettings {
  return {
    global: {
      theme: state.theme,
      primaryColor: state.primaryColor,
      relativeLineNumbers: state.relativeRows,
      escapeClearsVisual: state.escapeCancels,
    },
    db: { rowLimit: state.rowLimit, vimNavigation: state.vimNavigation },
  };
}

function fromSuiteSettings(settings: SuiteSettings): PreferencesState {
  return sanitize({
    theme: settings.global.theme,
    primaryColor: settings.global.primaryColor,
    relativeRows: settings.global.relativeLineNumbers,
    escapeCancels: settings.global.escapeClearsVisual,
    rowLimit: settings.db.rowLimit,
    vimNavigation: settings.db.vimNavigation,
  });
}

function createPreferencesStore() {
  const [state, setState] = createStore<PreferencesState>(sanitize(undefined));
  // Apply system defaults until suite YAML loads.
  applyTheme(state.theme);
  applyPrimaryColor(state.primaryColor);
  let revision = 0;
  let writeQueue: Promise<void> = Promise.resolve();

  const applyRemote = (settings: SuiteSettings) => {
    setState(fromSuiteSettings(settings));
    applyTheme(state.theme);
    applyPrimaryColor(state.primaryColor);
  };

  const loadRemote = async () => {
    const requestedAt = revision;
    try {
      const settings = await invoke<SuiteSettings>("load_suite_settings");
      if (revision === requestedAt) applyRemote(settings);
    } catch {
      // Browser-only development and unavailable IPC retain session defaults.
    }
  };

  const queueRemoteWrite = () => {
    const snapshot = toSuiteSettings(state);
    const requestedAt = revision;
    writeQueue = writeQueue.then(async () => {
      try {
        const saved = await invoke<SuiteSettings>("save_suite_settings", { settings: snapshot });
        if (revision === requestedAt) applyRemote(saved);
      } catch {
        // Keep the session value when native config is unavailable.
      }
    });
  };

  onMount(() => {
    void loadRemote();
    window.addEventListener("quak:suite-settings", loadRemote);
  });
  onCleanup(() => window.removeEventListener("quak:suite-settings", loadRemote));

  const update = (patch: Partial<PreferencesState>) => {
    revision++;
    setState(patch);
    queueRemoteWrite();
    if (patch.theme) applyTheme(patch.theme);
    if (patch.theme !== undefined || patch.primaryColor !== undefined) applyPrimaryColor(state.primaryColor);
  };

  const reset = () => {
    revision++;
    setState({ ...DEFAULTS });
    queueRemoteWrite();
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
