import { createMemo, createSignal, onCleanup, onMount } from "solid-js";
import { accentColorsFor, applyAccentColor, applyAppearance, DEFAULT_ACCENT_COLORS, withAppearanceDefaults } from "./appearance";
import type { AppearanceSettingsValue } from "./AppearanceSettings";

export interface AppearancePersistence {
  load: () => Promise<AppearanceSettingsValue>;
  save: (settings: AppearanceSettingsValue) => Promise<AppearanceSettingsValue>;
}

const DEFAULTS: AppearanceSettingsValue = {
  theme: "system",
  colorTheme: "github",
  primaryColor: null,
  primaryColorLight: DEFAULT_ACCENT_COLORS.light,
  primaryColorDark: DEFAULT_ACCENT_COLORS.dark,
};

/** Shared optimistic global.yml appearance state with cross-app focus/poll synchronization. */
export function createSyncedAppearance(persistence: AppearancePersistence) {
  const [settings, setSettings] = createSignal<AppearanceSettingsValue>(DEFAULTS);
  const systemTheme = window.matchMedia("(prefers-color-scheme: dark)");
  const [systemDark, setSystemDark] = createSignal(systemTheme.matches);
  const resolved = createMemo(() => {
    const theme = settings().theme;
    return theme === "system" ? (systemDark() ? "dark" : "light") : theme;
  });
  let revision = 0;
  let pendingWrites = 0;
  let writeQueue: Promise<void> = Promise.resolve();

  const apply = (next: AppearanceSettingsValue) => {
    const current = settings();
    if (current !== next && current.theme === next.theme && current.colorTheme === next.colorTheme && current.primaryColor === next.primaryColor && current.primaryColorLight === next.primaryColorLight && current.primaryColorDark === next.primaryColorDark) return;
    setSettings(next);
    applyAppearance({ appearance: next.theme, theme: next.colorTheme });
    applyAccentColor(accentColorsFor(next));
  };
  apply(DEFAULTS);

  const load = async () => {
    const requestedAt = revision;
    try {
      const next = withAppearanceDefaults(DEFAULTS, await persistence.load());
      if (revision === requestedAt && pendingWrites === 0) apply(next);
    } catch {
      // Browser development retains the current session settings.
    }
  };

  const update = (patch: Partial<AppearanceSettingsValue>) => {
    revision++;
    const next = { ...settings(), ...patch };
    apply(next);
    const requestedAt = revision;
    pendingWrites++;
    writeQueue = writeQueue.then(async () => {
      try {
        const saved = await persistence.save(next);
        if (revision === requestedAt) apply(withAppearanceDefaults(DEFAULTS, saved));
      } catch {
        // Keep the optimistic session value when native config is unavailable.
      } finally {
        pendingWrites--;
      }
    });
  };

  let timer: number | undefined;
  const onSystemThemeChange = () => {
    setSystemDark(systemTheme.matches);
    if (settings().theme === "system") applyAppearance({ appearance: "system", theme: settings().colorTheme });
  };
  onMount(() => {
    systemTheme.addEventListener("change", onSystemThemeChange);
    void load();
    window.addEventListener("focus", load);
    timer = window.setInterval(() => void load(), 2000);
  });
  onCleanup(() => {
    window.removeEventListener("focus", load);
    systemTheme.removeEventListener("change", onSystemThemeChange);
    if (timer !== undefined) window.clearInterval(timer);
  });

  return { settings, resolved, update };
}
