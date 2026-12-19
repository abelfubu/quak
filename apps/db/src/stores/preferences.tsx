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
import { applyAccentColor, applyAppearance, isColorTheme, resolveAppearance, type Appearance, type ColorTheme } from "@quak/ui";

export type Theme = Appearance;

export interface PreferencesState {
  /** Modal vim navigation in grids, lists, and editors. */
  vimNavigation: boolean;
  /** Esc leaves cell editing without committing. */
  escapeCancels: boolean;
  /** Distance-from-cursor row numbers for count motions (5j). */
  relativeRows: boolean;
  theme: Theme;
  colorTheme: ColorTheme;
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
  colorTheme: "github",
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
    colorTheme: isColorTheme(source.colorTheme) ? source.colorTheme : DEFAULTS.colorTheme,
    primaryColor,
    rowLimit,
  };
}

interface SuiteSettings {
  global: {
    theme: Theme;
    colorTheme: ColorTheme;
    primaryColor: string | null;
    relativeLineNumbers: boolean;
    escapeClearsVisual: boolean;
    vimNavigation?: boolean;
  };
  db: { rowLimit: number; vimNavigation: boolean };
}

function toSuiteSettings(state: PreferencesState): SuiteSettings {
  return {
    global: {
      theme: state.theme,
      colorTheme: state.colorTheme,
      primaryColor: state.primaryColor,
      relativeLineNumbers: state.relativeRows,
      escapeClearsVisual: state.escapeCancels,
      vimNavigation: state.vimNavigation,
    },
    db: { rowLimit: state.rowLimit, vimNavigation: state.vimNavigation },
  };
}

function fromSuiteSettings(settings: SuiteSettings): PreferencesState {
  return sanitize({
    theme: settings.global.theme,
    colorTheme: settings.global.colorTheme,
    primaryColor: settings.global.primaryColor,
    relativeRows: settings.global.relativeLineNumbers,
    escapeCancels: settings.global.escapeClearsVisual,
    rowLimit: settings.db.rowLimit,
    vimNavigation: settings.global.vimNavigation ?? settings.db.vimNavigation,
  });
}

function createPreferencesStore() {
  const [state, setState] = createStore<PreferencesState>(sanitize(undefined));
  const resolved = () => resolveAppearance(state.theme);
  // Apply system defaults until suite YAML loads.
  applyAppearance({ appearance: state.theme, theme: state.colorTheme });
  applyAccentColor(state.primaryColor);
  let revision = 0;
  let pendingWrites = 0;
  let writeQueue: Promise<void> = Promise.resolve();

  const applyRemote = (settings: SuiteSettings) => {
    setState(fromSuiteSettings(settings));
    applyAppearance({ appearance: state.theme, theme: state.colorTheme });
    applyAccentColor(state.primaryColor);
  };

  const loadRemote = async () => {
    const requestedAt = revision;
    try {
      const settings = await invoke<SuiteSettings>("load_suite_settings");
      if (revision === requestedAt && pendingWrites === 0) applyRemote(settings);
    } catch {
      // Browser-only development and unavailable IPC retain session defaults.
    }
  };

  const queueRemoteWrite = () => {
    const snapshot = toSuiteSettings(state);
    const requestedAt = revision;
    pendingWrites++;
    writeQueue = writeQueue.then(async () => {
      try {
        const saved = await invoke<SuiteSettings>("save_suite_settings", { settings: snapshot });
        if (revision === requestedAt) applyRemote(saved);
      } catch {
        // Keep the session value when native config is unavailable.
      } finally {
        pendingWrites--;
      }
    });
  };

  let refreshTimer: number | undefined;
  onMount(() => {
    void loadRemote();
    window.addEventListener("quak:suite-settings", loadRemote);
    window.addEventListener("focus", loadRemote);
    refreshTimer = window.setInterval(() => void loadRemote(), 2000);
  });
  onCleanup(() => {
    window.removeEventListener("quak:suite-settings", loadRemote);
    window.removeEventListener("focus", loadRemote);
    if (refreshTimer !== undefined) window.clearInterval(refreshTimer);
  });

  const update = (patch: Partial<PreferencesState>) => {
    revision++;
    setState(patch);
    queueRemoteWrite();
    if (patch.theme || patch.colorTheme) applyAppearance({ appearance: state.theme, theme: state.colorTheme });
    if (patch.theme !== undefined || patch.primaryColor !== undefined) applyAccentColor(state.primaryColor);
  };

  const reset = () => {
    revision++;
    setState({ ...DEFAULTS });
    queueRemoteWrite();
    applyAppearance({ appearance: DEFAULTS.theme, theme: DEFAULTS.colorTheme });
    applyAccentColor(DEFAULTS.primaryColor);
  };

  return { state, resolved, update, reset };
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
